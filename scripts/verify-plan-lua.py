# Runs the Redis Lua scripts of src/modules/billing/infrastructure/plans-store.ts against fakeredis (not a real Redis server).
# Start it with `npm run test:plan-scripts`: scripts/verify-plan-scripts.mjs hands over the scripts as JSON on standard input.
# After a change of the versions below: uv lock --script scripts/verify-plan-lua.py
#
# /// script
# requires-python = ">=3.12"
# dependencies = ["fakeredis[lua]==2.41.0"]
# ///
import json, sys, hashlib
import fakeredis
S = json.load(sys.stdin.buffer)
P = 'p:'
DUR = 30*24*3600*1000
def sha(x): return hashlib.sha256(x.encode()).hexdigest()
def fresh(): return fakeredis.FakeRedis(decode_responses=True)
def tx(id, plan='plus', rank=1, amount=150, user='123', now=1000, status='pending'):
    return dict(id=id, plan=plan, rank=rank, amount=amount, currency='XTR', locale='ru', userId=user,
                createdAt=now, expiresAt=now+900000, status=status)
def create(r, t): r.set(P+'transaction:'+t['id'], json.dumps(t), ex=86400)
def approve(r, id, amount, user, q, now):
    return json.loads(r.eval(S['approve'], 2, P+'transaction:'+id, P+'entitlement:'+user, id, amount, user, q, now, 99999999))
def grant(r, id, amount, user, charge, now):
    return json.loads(r.eval(S['grant'], 3, P+'transaction:'+id, P+'charge:'+sha(charge), P+'entitlement:'+user,
                             id, amount, user, charge, now, DUR, 99999999))
def refund(r, charge, now, user='123'):
    return r.eval(S['refund'], 1, P+'charge:'+sha(charge), now, P, user, 2*86400)
def ent(r, user):
    v = r.get(P+'entitlement:'+user); return json.loads(v) if v else None
ok = 0
def check(name, cond):
    global ok
    assert cond, name; ok += 1; print('ok  ', name)

# happy path
r = fresh(); create(r, tx('A'*32))
check('approve', approve(r,'A'*32,150,'123','q1',2000)['approved'] is True)
check('approve is idempotent for same query', approve(r,'A'*32,150,'123','q1',2001)['approved'] is True)
check('approve rejects another query', approve(r,'A'*32,150,'123','q2',2001)['approved'] is False)
g = grant(r,'A'*32,150,'123','c1',3000)
check('grant', g['status']=='granted' and g['plan']=='plus' and g['expiresAt']==3000+DUR)
g2 = grant(r,'A'*32,150,'123','c1',4000)
check('grant retry is done and does not extend', g2['status']=='done' and g2['expiresAt']==3000+DUR)
check('retry with other charge id is invalid', grant(r,'A'*32,150,'123','c2',4000)['status']=='invalid')

# wrong amount / user / not approved
r = fresh(); create(r, tx('B'*32))
check('amount mismatch not approved', approve(r,'B'*32,1,'123','q',2000)['approved'] is False)
check('other user not approved', approve(r,'B'*32,150,'999','q',2000)['approved'] is False)
check('grant without approval invalid', grant(r,'B'*32,150,'123','c',2000)['status']=='invalid')
check('expired invoice not approved', approve(r,'B'*32,150,'123','q',1000+900000)['approved'] is False)
check('no entitlement was created', ent(r,'123') is None)
check('unknown id not approved', approve(r,'Z'*32,150,'123','q',2000)['approved'] is False)

# renewal extends from current end
r = fresh(); create(r, tx('C'*32)); create(r, tx('D'*32))
approve(r,'C'*32,150,'123','q',2000); g=grant(r,'C'*32,150,'123','c1',3000)
approve(r,'D'*32,150,'123','q',4000); g=grant(r,'D'*32,150,'123','c2',5000)
check('renew extends from end', g['expiresAt']==3000+2*DUR)

# upgrade replaces plan; lower plan refused/extends higher
r = fresh(); create(r, tx('E'*32)); create(r, tx('F'*32,'ultra',3,1000))
approve(r,'E'*32,150,'123','q',2000); grant(r,'E'*32,150,'123','c1',3000)
approve(r,'F'*32,1000,'123','q',4000); g=grant(r,'F'*32,1000,'123','c2',5000)
check('upgrade becomes ultra from now', g['plan']=='ultra' and g['expiresAt']==5000+DUR)
create(r, tx('G'*32))
check('lower plan on higher active is refused', approve(r,'G'*32,150,'123','q',6000)['approved'] is False)

# refund
r = fresh(); create(r, tx('H'*32)); approve(r,'H'*32,150,'123','q',2000); grant(r,'H'*32,150,'123','c1',3000)
check('refund revokes', refund(r,'c1',4000)=='refunded' and ent(r,'123') is None)
check('refund twice is already', refund(r,'c1',4001)=='already')
check('unknown charge', refund(r,'nope',4002)=='unknown')
check('grant after refund gives nothing back', grant(r,'H'*32,150,'123','c1',5000)['status']=='done' and ent(r,'123') is None)
# refund of one of two renewals removes one period
r = fresh(); create(r, tx('I'*32)); create(r, tx('J'*32))
approve(r,'I'*32,150,'123','q',2000); grant(r,'I'*32,150,'123','c1',3000)
approve(r,'J'*32,150,'123','q',4000); grant(r,'J'*32,150,'123','c2',5000)
check('refund one renewal', refund(r,'c2',6000)=='refunded' and ent(r,'123')['expiresAt']==3000+DUR)
# charge id reuse for another transaction
r = fresh(); create(r, tx('K'*32)); create(r, tx('L'*32))
approve(r,'K'*32,150,'123','q',2000); grant(r,'K'*32,150,'123','c1',3000)
approve(r,'L'*32,150,'123','q',4000)
check('same charge id cannot pay another invoice', grant(r,'L'*32,150,'123','c1',5000)['status']=='invalid')
# both lower and higher invoices approved before either paid: lower extends higher pro rata only
r = fresh(); create(r, tx('M'*32)); create(r, tx('N'*32,'pro',2,400))
approve(r,'M'*32,150,'123','q',2000); approve(r,'N'*32,400,'123','q',2000)
grant(r,'N'*32,400,'123','c1',3000); g=grant(r,'M'*32,150,'123','c2',4000)
check('lower after higher is pro rata', g['plan']=='pro' and g['expiresAt']==3000+DUR+DUR*150//400)
check('other user cannot refund', refund(r,'c2',6500,'999')=='unknown')
r = fresh(); create(r, tx('O'*32,'pro',2,400)); create(r, tx('P'*32))
approve(r,'P'*32,150,'123','q',2000); approve(r,'O'*32,400,'123','q',2000)
grant(r,'O'*32,400,'123','c1',3000); grant(r,'P'*32,150,'123','c2',4000)
check('refunding pro-rata payment removes only its share', refund(r,'c2',5000)=='refunded' and ent(r,'123')['expiresAt']==3000+DUR)
r = fresh(); create(r, tx('Q'*32)); create(r, tx('R'*32,'ultra',3,1000))
approve(r,'Q'*32,150,'123','q',2000); grant(r,'Q'*32,150,'123','c1',3000)
approve(r,'R'*32,1000,'123','q',4000); grant(r,'R'*32,1000,'123','c2',5000)
check('refunding upgraded-away plan keeps the higher one', refund(r,'c1',6000)=='refunded' and ent(r,'123')['expiresAt']==5000+DUR)

# A refund takes back only what is left of the refunded payment's own period.
DAY = 24*3600*1000
def buy(r, id, now, charge, plan='plus', rank=1, amount=150):
    create(r, tx(id, plan, rank, amount, now=now)); approve(r,id,amount,'123','q',now); return grant(r,id,amount,'123',charge,now)
def left(r, now): e = ent(r,'123'); return (e['expiresAt']-now)/DAY if e else 0
r = fresh(); buy(r,'a'*32,0,'c1'); buy(r,'b'*32,40*DAY,'c2')
check('refunding a period that is over keeps the one bought later', refund(r,'c1',41*DAY)=='refunded' and left(r,41*DAY)==29)
check('the newer payment can still be refunded', refund(r,'c2',50*DAY)=='refunded' and left(r,50*DAY)==0)
r = fresh(); buy(r,'a'*32,0,'c1'); buy(r,'b'*32,20*DAY,'c2')
check('refunding a used period keeps the renewal that is running', refund(r,'c1',35*DAY)=='refunded' and left(r,35*DAY)==25)
r = fresh(); buy(r,'a'*32,0,'c1'); buy(r,'b'*32,1*DAY,'c2')
check('refunding a running period takes only its unused days', refund(r,'c1',10*DAY)=='refunded' and left(r,10*DAY)==30)
r = fresh(); buy(r,'a'*32,0,'c1'); buy(r,'b'*32,1*DAY,'c2'); buy(r,'c'*32,2*DAY,'c3')
refund(r,'c1',10*DAY)
check('after one refund the later periods begin earlier', refund(r,'c2',35*DAY)=='refunded' and left(r,35*DAY)==30)
r = fresh(); buy(r,'a'*32,0,'c1'); buy(r,'b'*32,1*DAY,'c2'); buy(r,'c'*32,2*DAY,'c3')
refund(r,'c1',10*DAY)
check('and a period that ended earlier because of it counts as over', refund(r,'c2',45*DAY)=='refunded' and left(r,45*DAY)==25)
r = fresh(); buy(r,'a'*32,0,'c1'); buy(r,'b'*32,1*DAY,'c2'); buy(r,'c'*32,5*DAY,'c3','ultra',3,1000); buy(r,'d'*32,36*DAY,'c4')
check('days lost to an upgrade are not taken from a later purchase', refund(r,'c2',40*DAY)=='refunded' and left(r,40*DAY)==26)

# Telegram repeats a confirmation until it gets 200, so a payment that did its work must answer that it is done.
r = fresh(); buy(r,'a'*32,0,'c1'); again = lambda now, charge='c1': grant(r,'a'*32,150,'123',charge,now)['status']
check('a repeated confirmation is done', again(1000)=='done' and left(r,0)==30)
check('another charge for a paid invoice is invalid', again(1000,'c9')=='invalid')
r.delete(P+'entitlement:123')
check('a repeated confirmation after the plan record is gone is done', again(2000)=='done' and ent(r,'123') is None)
refund(r,'c1',3000)
check('a repeated confirmation after a refund is done and gives nothing back', again(4000)=='done' and ent(r,'123') is None)

# Redis does not undo a script that fails half-way, so a damaged plan record must not stop one after it has begun to write.
def attempt(run):
    try: return run()
    except Exception as error: return {'status': 'failed: ' + type(error).__name__}
for name, record in [('without a rank', dict(plan='plus', expiresAt=9*DAY)), ('with a broken period', dict(plan='plus', rank=1, stars=150, expiresAt=9*DAY, periods=[dict(id='x')]))]:
    r = fresh(); r.set(P+'entitlement:123', json.dumps(record))
    check('a payment on a plan record '+name+' is granted', attempt(lambda: buy(r,'a'*32,0,'c1'))['status']=='granted' and left(r,0)>=30)
    check('and its refund works', refund(r,'c1',1000)=='refunded')
r = fresh(); buy(r,'a'*32,0,'c1'); e = ent(r,'123'); e['periods'].append(dict(id='x')); r.set(P+'entitlement:123', json.dumps(e))
check('a refund with a broken period in the record still takes its own back', attempt(lambda: refund(r,'c1',10*DAY))=='refunded' and ent(r,'123') is None)

# Telegram does not promise the order of updates, so a refund may be processed before the confirmation of its payment.
r = fresh(); create(r, tx('a'*32)); approve(r,'a'*32,150,'123','q',2000)
check('a refund before its confirmation is unknown', refund(r,'c1',3000)=='unknown' and refund(r,'c1',3500)=='unknown')
ttl = r.ttl(P+'charge:'+sha('c1'))
check('it is remembered for two days, longer than Telegram keeps an update', 86400 < ttl <= 2*86400)
check('the confirmation after it is done and gives nothing', grant(r,'a'*32,150,'123','c1',4000)['status']=='done' and ent(r,'123') is None)
receipt = json.loads(r.get(P+'transaction:'+'a'*32))
check('the receipt shows the payment and its refund', (receipt['status'], receipt['chargeId'], receipt['paidAt'], receipt['refundedAt'])==('paid','c1',4000,3000))
check('and stays as long as every other receipt', r.ttl(P+'transaction:'+'a'*32) > 2*86400 and r.ttl(P+'charge:'+sha('c1')) > 2*86400)
check('repeating both changes nothing', grant(r,'a'*32,150,'123','c1',5000)['status']=='done' and refund(r,'c1',5001)=='already' and ent(r,'123') is None)
check('the refunded invoice cannot be paid with another charge', grant(r,'a'*32,150,'123','c2',6000)['status']=='invalid')
r = fresh(); buy(r,'b'*32,0,'c1'); create(r, tx('a'*32)); approve(r,'a'*32,150,'123','q',2000); refund(r,'c2',3000)
check('a plan from another payment stays as it was', grant(r,'a'*32,150,'123','c2',4000)['status']=='done' and left(r,0)==30)
r = fresh(); create(r, tx('a'*32)); refund(r,'c1',1500)
check('a payment that was never approved stays invalid', grant(r,'a'*32,150,'123','c1',2000)['status']=='invalid')
approve(r,'a'*32,150,'123','q',2000)
check('so does another amount', grant(r,'a'*32,1,'123','c1',3000)['status']=='invalid')
r = fresh(); create(r, tx('a'*32)); approve(r,'a'*32,150,'123','q',2000); refund(r,'c1',3000,'999')
check('a refund to somebody else does not settle this payment', grant(r,'a'*32,150,'123','c1',4000)['status']=='invalid' and ent(r,'123') is None)
print('ALL', ok, 'passed')
