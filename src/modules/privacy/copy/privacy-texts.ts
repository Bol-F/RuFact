import type { AppLocale } from "#src/shared/i18n/i18n.ts";
import { HISTORY_MAX, HISTORY_RETENTION_SECONDS } from "#src/modules/account/domain/history-payload.ts";
import { SESSION_MAX_AGE_SECONDS } from "#src/modules/account/domain/session-ticket.ts";
import { ACCOUNT_DAYS, ENTRY_DAYS, MAX_ACTIONS, MAX_SIGN_INS, MAX_VISITS, NOTICE_VERSION } from "#src/modules/activity/domain/activity.ts";
import { ADMIN_LOG_SECONDS } from "#src/modules/admin/domain/admin-log.ts";
import { PLAN_PENDING_RETENTION_SECONDS, PLAN_RECEIPT_RETENTION_SECONDS, SUPPORT_RECEIPT_RETENTION_SECONDS } from "#src/modules/billing/domain/retention.ts";

/** What this installation of the site really does; the texts say nothing about the rest. */
export interface PrivacyFacts {
  /** Null until the owner has named who keeps the data. Records of visits cannot be switched on then. */
  operator: { name: string; contact: { href: string; text: string }; country: Record<AppLocale, string> } | null;
  /** The site's own language model is connected. */
  ownModel: boolean;
}

export interface PrivacySection {
  id: string;
  title: string;
  text: string[];
  /** What is kept, and what about it and for how long. */
  rows?: [what: string, detail: string][];
  after?: string[];
  links?: { text: string; href: string }[];
}

export interface PrivacyText { title: string; intro: string; contents: string; sections: PrivacySection[] }

const days = (seconds: number) => Math.round(seconds / 86_400);
const HISTORY = days(HISTORY_RETENTION_SECONDS), SIGN_IN = days(SESSION_MAX_AGE_SECONDS), LOG = days(ADMIN_LOG_SECONDS);
const PLAN = days(PLAN_RECEIPT_RETENTION_SECONDS), UNPAID = days(PLAN_PENDING_RETENTION_SECONDS), SUPPORT = days(SUPPORT_RECEIPT_RETENTION_SECONDS);
const { check: CHECKS, chat: CHATS } = HISTORY_MAX;

const TAVILY = "https://www.tavily.com/privacy", GOOGLE = "https://ai.google.dev/gemini-api/terms", VERCEL = "https://vercel.com/legal/privacy-notice", TELEGRAM = "https://telegram.org/privacy";

/** Only sections that are true here. `false` drops one. */
const present = (sections: (PrivacySection | false)[]) => sections.filter(section => section !== false);
const rows = (list: ([string, string] | false)[]) => list.filter(row => row !== false);

/**
 * Keep it true to the code: when something new is stored or sent, or a period changes, change it here too. When more is stored or
 * somebody else can see it, NOTICE_VERSION goes up as well, and everybody is asked again.
 */
export function privacyTexts({ operator, ownModel }: PrivacyFacts): Record<AppLocale, PrivacyText> {
  return {
    uz: {
      title: "Maxfiylik siyosati",
      intro: "RuFact nimani saqlaydi, uni kim ko‘radi, kimga yuboradi, qancha vaqt turadi va qanday o‘chirish mumkin. Reklama va kuzatuv xizmatlari yo‘q.",
      contents: "Sahifadagi bo‘limlar",
      sections: present([
        {
          id: "agreement", title: "Nimaga rozi bo‘lasiz",
          text: [
            `Tekshiruv, AI chat, fayl yuklash, bot va tariflardan foydalanish uchun shu siyosatga rozi bo‘lish kerak. Bu ${NOTICE_VERSION}-nashri. Mazmuni o‘zgarsa, sizdan yana so‘raladi.`,
            "Qisqasi: matnlaringiz tashqi qidiruv va AI xizmatlariga boradi. Hisobga kirsangiz, tashriflaringiz, IP manzilingiz, qurilmangiz, tekshirgan matnlaringiz va AI chat suhbatlaringiz saqlanadi, ularni sayt egasi ko‘ra oladi.",
            "Rozi bo‘lmasangiz ham sahifalarni o‘qishingiz, loyihaga yordam berishingiz, hisobga kirib o‘zingiz haqingizdagi yozuvlarni o‘chirishingiz mumkin. Bunda yangi hech narsa saqlanmaydi.",
          ],
        },
        {
          id: "texts", title: "Matnlaringiz qayerga boradi",
          text: ["Matnni tekshirish uchun RuFact uni tashqi xizmatlarga yuboradi. Ismingiz, Telegram ID va IP manzilingiz qo‘shilmaydi, lekin matnning o‘zidan kimligingiz bilinib qolishi mumkin. Shuning uchun shaxsiy yoki maxfiy ma’lumot yubormang."],
          rows: rows([
            ["Tavily (AQSH)", "Manbalarni topadi. Unga matningizdan tuzilgan qidiruv savollari boradi. Tavily shartlariga ko‘ra, u savollarning bir qismidan xizmatini yaxshilash uchun foydalanishi va ularni boshqa qidiruv xizmatlariga berishi mumkin. Saqlash muddati aytilmagan."],
            ["Google Gemini (AQSH)", "Matnni, topilgan parchalarni va yordamchiga yozgan savollaringizni oladi. RuFact bepul tarifdan foydalanadi. Google shartlariga ko‘ra, bu tarifda matn va javoblardan mahsulotlarni yaxshilash uchun foydalaniladi va ularni Google xodimlari o‘qishi mumkin. Qoidabuzarlikni aniqlash uchun ular 55 kun saqlanadi."],
            ownModel && ["RuFact’ning o‘z modeli", "Manbalar bo‘yicha tekshiruv so‘ralmasa, matn uslubini baholaydi. Render xizmatining Germaniyadagi serverida ishlaydi va matnni saqlamaydi."],
          ]),
          after: ["Yuklangan fayldan faqat matn olinadi, faylning o‘zi saqlanmaydi."],
          links: [{ text: "Tavily maxfiylik siyosati", href: TAVILY }, { text: "Gemini API shartlari", href: GOOGLE }],
        },
        {
          id: "visit", title: "Saytga shunchaki kirsangiz",
          text: [],
          rows: [
            ["Hosting", "Sayt Vercel (AQSH) serverlarida ishlaydi. Har bir so‘rov, jumladan IP manzilingiz va brauzeringiz nomi u orqali o‘tadi. Sayt egasi ko‘ra oladigan jurnal ko‘pi bilan 1 soat turadi."],
            ["Limitlar", "Bepul sayt hammaga yetishi uchun tekshiruvlar, yordamchiga yozilgan savollar, yuklangan fayllar va ixtiyoriy yordam uchun to‘lov so‘rovlari sanaladi. Sanoq IP manzildan maxfiy kalit bilan tuzilgan kod ostida ko‘pi bilan 2 kun turadi, koddan manzilni o‘qib bo‘lmaydi. Hisobga kirgan bo‘lsangiz, tarif olgan bo‘lsangiz yoki botga yozsangiz, ular Telegram hisobingiz bo‘yicha ham sanaladi. Hisob sahifasiga bir kundagi so‘rovlaringiz ham shunday kod ostida sanaladi."],
            ["Statistika", "Bir kunda nechta tekshiruv bo‘lgani va qancha vaqt olgani 35 kun saqlanadi. Unda odamlar va matnlar haqida hech narsa yo‘q."],
          ],
          links: [{ text: "Vercel maxfiylik xabari", href: VERCEL }],
        },
        {
          id: "sign-in", title: "Telegram orqali kirsangiz",
          text: ["Telegram saytga ID raqamingiz, ismingiz, @username va rasmingiz havolasini beradi. Shu siyosatga rozi bo‘lsangiz, ID, ism va @username saqlanadi, bo‘lmasangiz, sayt ID’dan faqat hisobingizni topish uchun foydalanadi. Fotosurat havolasi saqlanmaydi. Bu ma’lumot qaytish paytida bir lahza sahifa manzilida turadi, shuning uchun hosting jurnalida 1 soatgacha qolishi mumkin."],
          rows: [
            ["Hisob rasmi", "Tasodifiy tanlangan rasm hisobni o‘chirguningizcha saqlanadi."],
            ["Chiqishlar", `Hisobdan chiqsangiz, o‘sha kirishning kodi ${SIGN_IN} kun saqlanadi, shunda cookie’ning nusxasi ham ishlamaydi. Kod tasodifiy sondan tuzilgan. Hamma joyda birdan chiqsangiz, uning vaqti hisobingizning kodi ostida shuncha muddat turadi.`],
          ],
        },
        operator !== null ? {
          id: "records", title: "Kirib, siyosatga rozi bo‘lsangiz",
          text: ["Quyidagilar rozi bo‘lganingizdan boshlab saqlanadi. Botda rozi bo‘lsangiz ham shunday, lekin bot sizning IP manzilingiz va qurilmangizni bilmaydi va botdagi matnlar bu ro‘yxatga tushmaydi."],
          rows: [
            ["Kimligingiz", `Telegram ID, ism, @username, rozi bo‘lgan vaqtingiz va oxirgi tashrif: oxirgi tashrifdan keyin ${ACCOUNT_DAYS} kun.`],
            ["Tashriflar", `Vaqt, IP manzil, taxminiy mamlakat va shahar, brauzer, tizim, qurilma, til va birinchi ochilgan sahifa: ${ENTRY_DAYS} kun, ko‘pi bilan oxirgi ${MAX_VISITS} ta.`],
            ["Amallar", `Kirish va chiqish vaqti, IP manzili, joyi va qurilmasi; tekshiruv, chat, fayl yuklash, tarif olish, matnlarni saqlashni yoqish va o‘chirish, shuningdek botdagi tekshiruv va chat vaqti: ${ENTRY_DAYS} kun, ko‘pi bilan oxirgi ${MAX_ACTIONS} ta.`],
            ["Matn va suhbatlar", `Oxirgi ${CHECKS} ta tekshirilgan matn va ${CHATS} ta AI chat suhbati, shifrlangan holda. Matn ${HISTORY} kun, suhbat oxirgi xabardan keyin ${HISTORY} kun turadi. Saqlashni hisob sahifasida o‘chirib qo‘yishingiz mumkin, shunda saqlanganlari darhol o‘chadi.`],
            ["Brauzerlar", `Hisobingizga kirilgan oxirgi ${MAX_SIGN_INS} tagacha brauzer: oxirgi tashrifdan keyin ${ACCOUNT_DAYS} kun.`],
          ],
          after: [
            `Saqlangan matn va suhbatlaringiz hisob sahifangizda turadi. Tashriflar, amallar va brauzerlar haqidagi yozuvlarni esa faqat sayt egasi (${operator.name}) boshqaruv panelida, Telegram ID, ismingiz va @username yonida ko‘radi. Ularning nusxasini olish uchun sahifa oxiridagi manzilga yozing.`,
            `Sayt egasi tekshirgan matnlaringiz va AI chat suhbatlaringizni ham o‘qiy oladi, tarifingizni ko‘radi va sizni istalgan brauzerda hisobdan chiqarishi mumkin. Yozuvlar saytdan qanday foydalanilayotganini bilish, suiiste’molni aniqlash va muammo chiqqanda yordam berish uchun kerak. Cookie qiymatlari saqlanmaydi va hech kimga ko‘rsatilmaydi.`,
            `Sayt egasi yozuvlaringiz sahifasini ochsa yoki sizni hisobdan chiqarsa, bu ham qayd etiladi va ${LOG} kun saqlanadi. Barcha hisoblar ro‘yxati har safar qayd etilmaydi: unda ism, Telegram ID, tarif, oxirgi tashrif, uning joyi, IP manzili va qurilmasi ko‘rinadi. Siz rozi bo‘lishingizdan oldin saqlangan matnlar unga ko‘rinmaydi.`,
          ],
        } : {
          id: "records", title: "Kirib, siyosatga rozi bo‘lgan bo‘lsangiz",
          text: [`Tashriflarni yozib borish hozir o‘chirilgan. Ilgari yozilganlari muddati tugaguncha turadi: tashriflar va amallar ${ENTRY_DAYS} kun, Telegram ID, ism, @username va brauzerlar oxirgi tashrifdan keyin ${ACCOUNT_DAYS} kun. Rozi bo‘lgan hisoblarda oxirgi ${CHECKS} ta tekshirilgan matn va ${CHATS} ta suhbat ${HISTORY} kundan saqlanaveradi, uni hisob sahifasida o‘chirib qo‘yishingiz mumkin. Bularning hammasini sayt egasi ko‘ra oladi.`],
        },
        {
          id: "payments", title: "To‘lov qilsangiz",
          text: ["To‘lov Telegram ichida o‘tadi, RuFact karta ma’lumotlarini ko‘rmaydi. Tekshirish va pulni qaytarish uchun Telegram ID, miqdor, til, vaqt va kvitansiya raqami saqlanadi."],
          rows: [
            ["Tarif", `${PLAN} kun. Amaldagi tarifning o‘zi tugaganidan keyin yana 1 kun.`],
            ["Ixtiyoriy yordam", `${SUPPORT} kun.`],
            ["To‘lanmagan to‘lov so‘rovi", `${UNPAID} kun. Telegram’da tasdiqlangan, lekin to‘lanmay qolgani to‘langani kabi saqlanadi.`],
          ],
        },
        {
          id: "bot", title: "Telegram botda",
          text: ["Telegram xabarlaringizni o‘z qoidalariga ko‘ra saqlaydi. RuFact serverida quyidagilar turadi:"],
          rows: [
            ["Suhbat", "Yordamchi bilan oxirgi 3 savol-javob: oxirgi xabardan keyin 30 daqiqa."],
            ["Sozlamalar", "Til: 30 kun. Chat rejimi: undan chiqquningizcha."],
            ["Rozilik", `Siyosatga rozi bo‘lganingiz belgisi: ${ACCOUNT_DAYS} kun.`],
            ["Yetkazish", "Yuborilmay qolgan tayyor javob: 24 soatgacha. Xabarga javob berilgani haqidagi belgi: 48 soat."],
          ],
          after: [`/forget buyrug‘i suhbat va sozlamalarni darhol o‘chiradi va rozilikni qaytarib oladi. Shundan keyin hisobingiz haqida yangi hech narsa yozilmaydi, yozilganlari ${ENTRY_DAYS} kun ichida butunlay o‘chadi. Saytda saqlangan matnlarni hisob sahifasida o‘chirasiz.`],
          links: [{ text: "Telegram maxfiylik siyosati", href: TELEGRAM }],
        },
        {
          id: "browser", title: "Brauzeringizda",
          text: ["Bu ma’lumotlar qurilmangizda turadi, ularni brauzer sozlamalaridan ham o‘chirishingiz mumkin."],
          rows: rows([
            ["rufact_session", `Hisobga kirganingizni eslab turadigan cookie: ${SIGN_IN} kun yoki chiqquningizcha. Brauzer shu vaqtgacha hisob rasmingiz kodini, kirish paytida esa 10 daqiqa ishlaydigan bir martalik kodni ham saqlaydi.`],
            ["rufact_agreed", `Siyosatga rozi bo‘lganingizni eslab turadigan cookie: ${ACCOUNT_DAYS} kun, hisobdan chiqquningizcha yoki rozilikni qaytarib olguningizcha. Hisobdan chiqqaningizdan keyin yoki siyosatga hali rozi bo‘lmagan hisobga kirganingizda sayt yana so‘raydi, chunki har kim o‘zi rozi bo‘lishi kerak.`],
            operator !== null && ["rufact_visits", `Hisobga kirganingizda shu brauzerdagi tashriflar yozilishini bildiradigan cookie: ${ACCOUNT_DAYS} kun yoki hisobdan chiqquningizcha. Uning yonida oxirgi sahifani qachon ochganingiz turadi.`],
            ["Sozlamalar", "Til, ko‘rinish, matn o‘lchami, panda, bayram bezaklari va savollarga javobingiz: o‘zingiz tozalamaguningizcha."],
            ["Tekshiruvlar tarixi", "Faqat o‘zingiz yoqsangiz: oxirgi 20 ta matn, 30 kun."],
            ["Ochiq suhbat va qoralama", "Shu oynani yopguningizcha."],
          ]),
        },
        {
          id: "delete", title: "Nimalar qila olasiz",
          text: [
            "Hisob sahifasida saqlangan matnlarni ko‘rasiz va o‘chirasiz, saqlashni to‘xtatasiz, boshqa brauzerlarda hisobdan chiqasiz va butun hisobni o‘chirasiz.",
            ...(operator ? ["Siz haqingizda yana nima yozilganini bilish uchun shu sahifa oxiridagi manzilga yozing."] : []),
            `Hisobni o‘chirsangiz, saqlangan matn va suhbatlar, hisob rasmi va botdagi sozlamalar darhol o‘chadi. Telegram ID, ism, @username, tashriflar, IP manzillar, qurilmalar va amallar yana ${ENTRY_DAYS} kun turadi, bu vaqtda ularni sayt egasi ko‘ra oladi, keyin ular butunlay o‘chadi. Rozilikni qaytarib olsangiz ham shunday bo‘ladi, faqat hisob rasmi va botdagi til qoladi.`,
            "Bundan tashqari, quyidagilar o‘z muddati tugaguncha qoladi: to‘lov yozuvlari va amaldagi tarif, limit sanoqlari, tugatilgan kirishlarning kodlari va sayt egasining jurnali. Tavily va Google olgan matnlarni hamda Telegram’dagi xabarlarni RuFact o‘chira olmaydi.",
          ],
          links: [{ text: "Hisob sahifasini ochish", href: "/account" }],
        },
        {
          id: "contact", title: "Kim javob beradi",
          text: operator ? [
            `Ma’lumotlar uchun ${operator.name} javob beradi. O‘zingiz haqingizdagi ma’lumotni so‘rash, tuzatish yoki o‘chirtirish uchun quyidagi manzilga yozing.`,
            `Ma’lumotlar bazasi Upstash xizmatida, serveri joylashgan davlat: ${operator.country.uz}.`,
          ] : ["Ma’lumotlar bazasi Upstash xizmatida ishlaydi. Savollar uchun sahifa pastidagi “Fikr bildirish” tugmasidan foydalaning. U GitHub’da ochiq forma ochadi, shuning uchun shaxsiy ma’lumot yozmang."],
          links: operator ? [operator.contact] : undefined,
        },
      ]),
    },
    ru: {
      title: "Политика конфиденциальности",
      intro: "Что RuFact хранит, кто это видит, кому отправляет, сколько это лежит и как это удалить. Рекламы и сервисов слежения на сайте нет.",
      contents: "Разделы страницы",
      sections: present([
        {
          id: "agreement", title: "На что вы соглашаетесь",
          text: [
            `Чтобы проверять тексты, загружать файлы, пользоваться AI-чатом, ботом и тарифами, нужно принять эту политику. Это её версия ${NOTICE_VERSION}. Если изменится суть, мы спросим вас снова.`,
            "Коротко: ваши тексты уходят внешним сервисам поиска и ИИ. Если вы вошли в аккаунт, сохраняются посещения, IP-адрес, устройство, проверенные тексты и разговоры в AI-чате, и их может видеть владелец сайта.",
            "Без согласия можно читать страницы, поддержать проект, войти в аккаунт и удалить записи о себе. Ничего нового при этом не сохраняется.",
          ],
        },
        {
          id: "texts", title: "Куда попадают ваши тексты",
          text: ["Чтобы проверить текст, RuFact отправляет его внешним сервисам. Имя, Telegram ID и IP-адрес не добавляются, но сам текст может рассказать, кто вы. Поэтому не отправляйте личные и секретные данные."],
          rows: rows([
            ["Tavily (США)", "Находит источники. Получает поисковые запросы, составленные по вашему тексту. По своим условиям Tavily может использовать часть запросов для улучшения сервиса и передавать их другим поисковым службам. Срок хранения не указан."],
            ["Google Gemini (США)", "Получает текст, найденные фрагменты и ваши вопросы помощнику. RuFact пользуется бесплатным тарифом. По условиям Google на нём тексты и ответы используются для улучшения продуктов, и их могут читать сотрудники Google. Для поиска нарушений они хранятся 55 дней."],
            ownModel && ["Собственная модель RuFact", "Оценивает стиль текста, если проверка по источникам не нужна. Работает на сервере Render в Германии и текст не сохраняет."],
          ]),
          after: ["Из загруженного файла берётся только текст, сам файл не сохраняется."],
          links: [{ text: "Политика конфиденциальности Tavily", href: TAVILY }, { text: "Условия Gemini API", href: GOOGLE }],
        },
        {
          id: "visit", title: "Если вы просто зашли на сайт",
          text: [],
          rows: [
            ["Хостинг", "Сайт работает на серверах Vercel (США). Через них проходит каждый запрос вместе с вашим IP-адресом и названием браузера. Журнал, который может открыть владелец сайта, хранится не дольше 1 часа."],
            ["Лимиты", "Чтобы бесплатный сайт работал для всех, он считает проверки, вопросы помощнику, загруженные файлы и счета на добровольную поддержку. Счётчик хранится до 2 дней под кодом, который составлен из IP-адреса с помощью секретного ключа: прочитать адрес по коду нельзя. Если вы вошли в аккаунт, купили тариф или пишете боту, они считаются и по аккаунту Telegram. Под таким же кодом считаются и ваши запросы к страницам аккаунта за день."],
            ["Статистика", "Сколько проверок было за день и сколько они длились: 35 дней. О людях и текстах там ничего нет."],
          ],
          links: [{ text: "Уведомление Vercel о конфиденциальности", href: VERCEL }],
        },
        {
          id: "sign-in", title: "Если вы вошли через Telegram",
          text: ["Telegram передаёт сайту ваш ID, имя, @username и ссылку на фото. Если вы приняли эту политику, сохраняются ID, имя и @username, а если нет, ID нужен сайту только для того, чтобы найти ваш аккаунт. Ссылка на фото не сохраняется. При возвращении из Telegram эти данные на мгновение оказываются в адресе страницы, поэтому могут остаться в журнале хостинга до 1 часа."],
          rows: [
            ["Аватар", "Случайная картинка хранится, пока вы не удалите аккаунт."],
            ["Выходы", `Когда вы выходите, код этого входа хранится ${SIGN_IN} дней, чтобы не сработала и копия cookie. Код составлен из случайного числа. Если вы выходите сразу везде, время этого действия столько же лежит под кодом вашего аккаунта.`],
          ],
        },
        operator !== null ? {
          id: "records", title: "Если вы вошли и приняли политику",
          text: ["Всё это хранится с момента вашего согласия. Если вы согласились в боте, тоже, но бот не знает ваш IP-адрес и устройство, а тексты из бота сюда не попадают."],
          rows: [
            ["Кто вы", `Telegram ID, имя, @username, время согласия и последнее посещение: ${ACCOUNT_DAYS} дней после последнего посещения.`],
            ["Посещения", `Время, IP-адрес, примерные страна и город, браузер, система, устройство, язык и первая открытая страница: ${ENTRY_DAYS} дней, не больше ${MAX_VISITS} последних.`],
            ["Действия", `Время, IP-адрес, место и устройство при входе и выходе; время проверки, чата, загрузки файла, покупки тарифа, включения и выключения сохранения текстов, а также проверок и чата в боте: ${ENTRY_DAYS} дней, не больше ${MAX_ACTIONS} последних.`],
            ["Тексты и разговоры", `Последние проверенные тексты (${CHECKS}) и разговоры в AI-чате (${CHATS}) в зашифрованном виде. Текст хранится ${HISTORY} дней, разговор — ${HISTORY} дней после последнего сообщения. Сохранение можно выключить на странице аккаунта, тогда всё сохранённое сразу удаляется.`],
            ["Браузеры", `До ${MAX_SIGN_INS} последних браузеров, в которых открыт ваш аккаунт: ${ACCOUNT_DAYS} дней после последнего посещения.`],
          ],
          after: [
            `Сохранённые тексты и разговоры есть на вашей странице аккаунта. Записи о посещениях, действиях и браузерах видит только владелец сайта (${operator.name}) в панели управления, рядом с вашим Telegram ID, именем и @username. Чтобы получить их копию, напишите по адресу в конце этой страницы.`,
            `Владелец сайта может прочитать и проверенные вами тексты, и разговоры в AI-чате, видит ваш тариф и может завершить ваш сеанс в любом браузере. Записи нужны, чтобы понимать, как пользуются сайтом, замечать злоупотребления и помогать при неполадках. Значения cookie не хранятся и никому не показываются.`,
            `Если владелец сайта открывает страницу с вашими записями или завершает ваш сеанс, это тоже отмечается и хранится ${LOG} дней. Просмотр общего списка аккаунтов не отмечается: в нём видны имя, Telegram ID, тариф, последнее посещение, его место, IP-адрес и устройство. Тексты, сохранённые до вашего согласия, ему не видны.`,
          ],
        } : {
          id: "records", title: "Если вы вошли и приняли политику",
          text: [`Запись посещений сейчас выключена. То, что было записано раньше, хранится до конца своего срока: посещения и действия ${ENTRY_DAYS} дней, Telegram ID, имя, @username и браузеры ${ACCOUNT_DAYS} дней после последнего посещения. В аккаунтах, где дано согласие, по-прежнему сохраняются последние проверенные тексты (${CHECKS}) и разговоры (${CHATS}), каждый на ${HISTORY} дней, выключить это можно на странице аккаунта. Всё это может видеть владелец сайта.`],
        },
        {
          id: "payments", title: "Если вы платили",
          text: ["Оплата проходит внутри Telegram, данных карты RuFact не видит. Для сверки и возврата хранятся Telegram ID, сумма, язык, время и номер квитанции."],
          rows: [
            ["Тариф", `${PLAN} дней. Сам действующий тариф — ещё 1 день после окончания.`],
            ["Добровольная поддержка", `${SUPPORT} дней.`],
            ["Неоплаченный счёт", `${UNPAID} день. Счёт, который вы подтвердили в Telegram, но не оплатили, хранится как оплаченный.`],
          ],
        },
        {
          id: "bot", title: "В Telegram-боте",
          text: ["Telegram хранит ваши сообщения по своим правилам. На сервере RuFact лежит следующее:"],
          rows: [
            ["Разговор", "Последние 3 вопроса помощнику и ответы: 30 минут после последнего сообщения."],
            ["Настройки", "Язык: 30 дней. Режим чата: пока вы из него не выйдете."],
            ["Согласие", `Отметка о том, что вы приняли политику: ${ACCOUNT_DAYS} дней.`],
            ["Доставка", "Готовый ответ, который ещё не отправлен: до 24 часов. Отметка, что на сообщение ответили: 48 часов."],
          ],
          after: [`Команда /forget сразу удаляет разговор и настройки и отзывает согласие. После этого ничего нового о вашем аккаунте не записывается, а записанное стирается окончательно в течение ${ENTRY_DAYS} дней. Тексты, сохранённые на сайте, удаляются на странице аккаунта.`],
          links: [{ text: "Политика конфиденциальности Telegram", href: TELEGRAM }],
        },
        {
          id: "browser", title: "В вашем браузере",
          text: ["Эти данные лежат на вашем устройстве, их можно удалить и в настройках браузера."],
          rows: rows([
            ["rufact_session", `Cookie, по которому сайт помнит, что вы вошли: ${SIGN_IN} дней или до выхода. До тех пор браузер хранит и код вашего аватара, а во время входа — одноразовый код, который действует 10 минут.`],
            ["rufact_agreed", `Cookie, по которому сайт помнит, что вы приняли политику: ${ACCOUNT_DAYS} дней, пока вы не выйдете из аккаунта или не отзовёте согласие. После выхода или при входе в аккаунт, где согласия ещё нет, сайт спросит снова: каждый должен согласиться сам.`],
            operator !== null && ["rufact_visits", `Cookie с отметкой, что посещения в этом браузере записываются, пока вы в аккаунте: ${ACCOUNT_DAYS} дней или до выхода. Рядом с ней браузер помнит, когда вы последний раз открывали страницу.`],
            ["Настройки", "Язык, оформление, размер текста, панда, праздничные украшения и ваши ответы на вопросы сайта: пока вы их не очистите."],
            ["История проверок", "Только если вы её включили: последние 20 текстов, 30 дней."],
            ["Открытый разговор и черновик", "Пока вы не закроете вкладку."],
          ]),
        },
        {
          id: "delete", title: "Что вы можете сделать",
          text: [
            "На странице аккаунта можно посмотреть и удалить сохранённые тексты, выключить сохранение, выйти в других браузерах и удалить весь аккаунт.",
            ...(operator ? ["Чтобы узнать, что ещё записано о вас, напишите по адресу в конце этой страницы."] : []),
            `Когда вы удаляете аккаунт, сохранённые тексты и разговоры, аватар и настройки в боте удаляются сразу. Telegram ID, имя, @username, посещения, IP-адреса, устройства и действия хранятся ещё ${ENTRY_DAYS} дней: всё это время их может видеть владелец сайта, потом они стираются окончательно. То же самое будет, если вы отзовёте согласие, только аватар и язык в боте останутся.`,
            "Кроме того, до конца своего срока остаются записи об оплате и действующий тариф, счётчики лимитов, коды завершённых сеансов и журнал владельца сайта. Тексты, которые уже получили Tavily и Google, и сообщения в Telegram RuFact удалить не может.",
          ],
          links: [{ text: "Открыть страницу аккаунта", href: "/account" }],
        },
        {
          id: "contact", title: "Кто за это отвечает",
          text: operator ? [
            `За данные отвечает ${operator.name}. Чтобы запросить, исправить или удалить данные о себе, напишите по адресу ниже.`,
            `База данных работает в сервисе Upstash, страна сервера: ${operator.country.ru}.`,
          ] : ["База данных работает в сервисе Upstash. Вопросы можно задать через «Обратную связь» внизу страницы. Она открывает публичную форму на GitHub, поэтому не пишите там личные данные."],
          links: operator ? [operator.contact] : undefined,
        },
      ]),
    },
    en: {
      title: "Privacy policy",
      intro: "What RuFact stores, who can see it, where it sends it, how long it stays and how to delete it. There are no adverts and no tracking services.",
      contents: "On this page",
      sections: present([
        {
          id: "agreement", title: "What you agree to",
          text: [
            `To check texts, upload files and use the AI chat, the bot and the plans, you need to agree to this policy. This is version ${NOTICE_VERSION}. If it changes in substance, you are asked again.`,
            "In short: your texts go to outside search and AI services. If you are signed in, your visits, IP address, device, checked texts and AI chats are saved, and the site’s owner can see them.",
            "Without agreeing you can read the pages, support the project, and sign in to delete the records about you. Nothing new is stored then.",
          ],
        },
        {
          id: "texts", title: "Where your texts go",
          text: ["To check a text, RuFact sends it to outside services. Your name, Telegram ID and IP address are not added, but the text itself may show who you are. So don’t send personal or secret information."],
          rows: rows([
            ["Tavily (USA)", "Finds the sources. It gets search questions made from your text. By its terms, Tavily may use parts of them to improve its service and may pass them to other search services. It names no period for keeping them."],
            ["Google Gemini (USA)", "Gets the text, the passages found and your questions to the helper. RuFact uses the free plan. By Google’s terms, texts and answers on that plan are used to improve its products, and Google’s staff may read them. They are kept for 55 days to detect misuse."],
            ownModel && ["RuFact’s own model", "Rates the wording of a text when no source check is asked for. It runs on a Render server in Germany and does not keep the text."],
          ]),
          after: ["Only the text is taken from an uploaded file. The file itself is not stored."],
          links: [{ text: "Tavily’s privacy policy", href: TAVILY }, { text: "Gemini API terms", href: GOOGLE }],
        },
        {
          id: "visit", title: "If you just visit the site",
          text: [],
          rows: [
            ["Hosting", "The site runs on servers of Vercel (USA). Every request passes through them with your IP address and the name of your browser. The log that the site’s owner can open is kept for 1 hour at most."],
            ["Limits", "So that the free site keeps working for everybody, checks, questions to the helper, uploads and invoices for voluntary support are counted. The count is kept for up to 2 days under a code made from your IP address with a secret key; the address can’t be read from the code. If you are signed in, have a plan or write to the bot, they are counted by your Telegram account as well. Your requests to the account pages in a day are counted under such a code too."],
            ["Statistics", "How many checks there were in a day and how long they took: 35 days. Nothing in them is about people or texts."],
          ],
          links: [{ text: "Vercel’s privacy notice", href: VERCEL }],
        },
        {
          id: "sign-in", title: "If you sign in with Telegram",
          text: ["Telegram gives the site your ID, name, @username and a link to your photo. If you agree to this policy, the ID, name and @username are stored. If you don’t, the site uses the ID only to find your account. The photo link is not stored. When you come back from Telegram, this data is in the page’s address for a moment, so it can stay in the hosting log for up to 1 hour."],
          rows: [
            ["Account picture", "A random picture is kept until you delete the account."],
            ["Signing out", `When you sign out, a code for that sign-in is kept for ${SIGN_IN} days, so that a copy of the cookie stops working too. The code is made from a random number. If you sign out everywhere at once, the time of that is kept equally long under a code for your account.`],
          ],
        },
        operator !== null ? {
          id: "records", title: "If you sign in and agree to the policy",
          text: ["All of this is stored from the moment you agree. It is the same if you agree in the bot, but the bot doesn’t know your IP address or device, and texts from the bot are not saved here."],
          rows: [
            ["Who you are", `Telegram ID, first name, @username, when you agreed and your last visit: ${ACCOUNT_DAYS} days after your last visit.`],
            ["Visits", `Time, IP address, approximate country and city, browser, system, device, language and the first page you opened: ${ENTRY_DAYS} days, the last ${MAX_VISITS} at most.`],
            ["Actions", `Time, IP address, place and device when you sign in or out; the time you checked a text, chatted, uploaded a file, bought a plan, switched saving texts on or off, or checked or chatted in the bot: ${ENTRY_DAYS} days, the last ${MAX_ACTIONS} at most.`],
            ["Texts and chats", `Your last ${CHECKS} checked texts and ${CHATS} AI chats, encrypted. A text stays for ${HISTORY} days, a chat for ${HISTORY} days after its last message. You can switch saving off on the account page, and everything saved is then deleted at once.`],
            ["Browsers", `Up to ${MAX_SIGN_INS} browsers in which your account was opened last: ${ACCOUNT_DAYS} days after your last visit.`],
          ],
          after: [
            `Your saved texts and chats are on your account page. The records of your visits, actions and browsers are shown only to the site’s owner (${operator.name}), in the admin panel, next to your Telegram ID, name and @username. To get a copy of them, write to the address at the end of this page.`,
            `The site’s owner can also read the texts you checked and your AI chats, sees your plan and can sign you out of any browser. The records show how the site is used, reveal misuse and help when something goes wrong. The values of cookies are not stored and are shown to nobody.`,
            `If the owner opens the page with your records or signs you out, that is written down too and kept for ${LOG} days. Looking at the list of all accounts is not written down. It shows your name, Telegram ID, plan and last visit with its place, IP address and device. Texts saved before you agreed are not shown to the owner.`,
          ],
        } : {
          id: "records", title: "If you signed in and agreed to the policy",
          text: [`Recording visits is switched off now. What was recorded earlier stays until its time is up: visits and actions for ${ENTRY_DAYS} days, your Telegram ID, name, @username and browsers for ${ACCOUNT_DAYS} days after your last visit. Accounts that agreed still save their last ${CHECKS} checked texts and ${CHATS} conversations, each for ${HISTORY} days, which you can switch off on the account page. The site’s owner can see all of this.`],
        },
        {
          id: "payments", title: "If you paid",
          text: ["Payments happen inside Telegram, and RuFact never sees card details. For checking and refunds it keeps your Telegram ID, the amount, the language, the time and the receipt number."],
          rows: [
            ["Plan", `${PLAN} days. The active plan itself: 1 more day after it ends.`],
            ["Voluntary support", `${SUPPORT} days.`],
            ["Unpaid invoice", `${UNPAID} day. An invoice you confirmed in Telegram but did not pay is kept like a paid one.`],
          ],
        },
        {
          id: "bot", title: "In the Telegram bot",
          text: ["Telegram keeps your messages under its own rules. RuFact’s server keeps the following:"],
          rows: [
            ["Conversation", "The last 3 questions to the helper and their answers: 30 minutes after the last message."],
            ["Settings", "Language: 30 days. Chat mode: until you leave it."],
            ["Agreement", `A mark that you agreed to the policy: ${ACCOUNT_DAYS} days.`],
            ["Delivery", "A finished answer that has not been sent yet: up to 24 hours. A mark that a message was answered: 48 hours."],
          ],
          after: [`The /forget command deletes the conversation and the settings at once and takes your agreement back. From then on nothing new is recorded about your account, and what was recorded is erased for good within ${ENTRY_DAYS} days. You delete the texts saved on the site on the account page.`],
          links: [{ text: "Telegram’s privacy policy", href: TELEGRAM }],
        },
        {
          id: "browser", title: "In your browser",
          text: ["This is on your own device, and you can also delete it in the browser’s settings."],
          rows: rows([
            ["rufact_session", `The cookie that remembers you are signed in: ${SIGN_IN} days, or until you sign out. Until then the browser also keeps the code of your account picture and, while you sign in, a one-time code that works for 10 minutes.`],
            ["rufact_agreed", `The cookie that remembers you agreed to the policy: ${ACCOUNT_DAYS} days, until you sign out or take the agreement back. After you sign out, or sign in to an account that has not agreed yet, the site asks again, because everybody has to agree for themselves.`],
            operator !== null && ["rufact_visits", `The cookie that says visits in this browser are recorded while you are signed in: ${ACCOUNT_DAYS} days, or until you sign out. Next to it the browser remembers when you last opened a page.`],
            ["Settings", "Language, look, text size, the panda, holiday decorations and your answers to the site’s questions: until you clear them."],
            ["Check history", "Only if you switched it on: the last 20 texts, 30 days."],
            ["Open conversation and draft", "Until you close the tab."],
          ]),
        },
        {
          id: "delete", title: "What you can do",
          text: [
            "On the account page you can see and delete your saved texts, switch saving off, sign out in other browsers and delete the whole account.",
            ...(operator ? ["To find out what else is recorded about you, write to the address at the end of this page."] : []),
            `When you delete the account, saved texts and chats, your picture and your bot settings are deleted at once. Your Telegram ID, name, @username, visits, IP addresses, devices and actions stay for ${ENTRY_DAYS} more days. The site’s owner can see them during that time, and then they are erased for good. The same happens if you take your agreement back, except that your picture and the bot’s language stay.`,
            "Besides that, these stay until their time is up: payment records and an active plan, limit counts, the codes of ended sign-ins and the owner’s log. RuFact can’t delete texts that Tavily and Google have already received, or messages in Telegram.",
          ],
          links: [{ text: "Open the account page", href: "/account" }],
        },
        {
          id: "contact", title: "Who is responsible",
          text: operator ? [
            `${operator.name} is responsible for the data. To ask for, correct or delete data about you, write to the address below.`,
            `The database runs at Upstash, on a server in this country: ${operator.country.en}.`,
          ] : ["The database runs at Upstash. For questions, use “Feedback” at the bottom of the page. It opens a public form on GitHub, so don’t write personal information there."],
          links: operator ? [operator.contact] : undefined,
        },
      ]),
    },
  };
}
