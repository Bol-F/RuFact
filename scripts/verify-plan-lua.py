# Runs the Redis Lua scripts of src/modules/billing/infrastructure/plans-store.ts against fakeredis (not a real Redis server).
#   node --experimental-strip-types -e "import('./src/modules/billing/infrastructure/plans-store.ts').then(m=>require('fs').writeFileSync(process.env.TEMP+'/plan-scripts.json',JSON.stringify({approve:m.PLAN_APPROVE_SCRIPT,grant:m.PLAN_GRANT_SCRIPT,refund:m.PLAN_REFUND_SCRIPT})))"
#   uv run --no-project --with "fakeredis[lua]" python scripts/verify-plan-lua.py
import json, os, hashlib
import fakeredis
S = json.load(open(os.path.join(os.environ['TEMP'], 'plan-scripts.json')))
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
    return r.eval(S['refund'], 1, P+'charge:'+sha(charge), now, DUR, P, user)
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
check('grant after refund invalid', grant(r,'H'*32,150,'123','c1',5000)['status']=='invalid')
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
print('ALL', ok, 'passed')
