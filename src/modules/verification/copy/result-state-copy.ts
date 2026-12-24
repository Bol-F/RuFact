import type { AnalysisErrorKind } from "../client/analyze-text.ts";
import type { AppLocale } from "#src/shared/i18n/i18n.ts";

interface ResultStateCopy {
  errors: Record<AnalysisErrorKind, { title: string; body: string }>;
  /** States the server's Retry-After once; the live countdown is on the retry button. */
  serverWait: (seconds: number) => string;
  retryIn: (seconds: number) => string;
  /** Instead of the two above when the wait is hours long, because a limit of the day is used up. */
  dayUsedUp: { title: string; body: (time: string) => string };
  textKept: string;
  checkAgain: string;
  stopWaiting: string;
  elapsed: (seconds: number) => string;
  /** What the pending check does, and its announcement for screen readers. */
  loadingSources: string;
  loadingStyle: string;
  started: string;
}

export const resultStateCopy: Record<AppLocale, ResultStateCopy> = {
  en: {
    errors: {
      cancelled: { title: "Check stopped", body: "You stopped waiting for the result." },
      timeout: { title: "The check took too long", body: "The server did not respond in time. Try again in a minute." },
      network: { title: "No connection to the server", body: "Check your internet connection and try again." },
      "rate-limited": { title: "Too many checks in a short time", body: "Wait a minute and try again." },
      rejected: { title: "The request was not accepted", body: "The server could not accept this text. Reload the page and try again." },
      unavailable: { title: "The service is temporarily unavailable", body: "This is a technical failure, not an assessment of your text. Try again later." },
    },
    serverWait: seconds => `The server asked to wait ${seconds} s before the next check.`,
    retryIn: seconds => `Try again in ${seconds} s`,
    dayUsedUp: {
      title: "Today’s limit is used up",
      body: time => `Without signing in, everyone on the same network shares this limit. Checks work again at ${time}. Our Telegram bot has a limit of its own.`,
    },
    textKept: "Your text is still in the field.",
    checkAgain: "Check again",
    stopWaiting: "Stop waiting",
    elapsed: seconds => `${seconds} s elapsed`,
    loadingSources: "Looking for sources and comparing the claims with them.",
    loadingStyle: "Assessing the writing style. Source checking is not available for this text.",
    started: "Check started.",
  },
  ru: {
    errors: {
      cancelled: { title: "Проверка остановлена", body: "Вы перестали ждать результат." },
      timeout: { title: "Проверка заняла слишком много времени", body: "Сервер не ответил вовремя. Повторите проверку через минуту." },
      network: { title: "Нет связи с сервером", body: "Проверьте подключение к интернету и повторите проверку." },
      "rate-limited": { title: "Слишком много проверок подряд", body: "Подождите минуту и повторите проверку." },
      rejected: { title: "Запрос не принят", body: "Сервер не смог принять этот текст. Обновите страницу и попробуйте снова." },
      unavailable: { title: "Сервис временно недоступен", body: "Это технический сбой, а не оценка вашего текста. Повторите проверку позже." },
    },
    serverWait: seconds => `Сервер попросил подождать ${seconds} с перед следующей проверкой.`,
    retryIn: seconds => `Повторить через ${seconds} с`,
    dayUsedUp: {
      title: "Лимит на сегодня исчерпан",
      body: time => `Без входа в аккаунт этот лимит общий для всех в одной сети. Проверки снова заработают в ${time}. У нашего Telegram-бота свой лимит.`,
    },
    textKept: "Ваш текст остался в поле.",
    checkAgain: "Проверить снова",
    stopWaiting: "Остановить ожидание",
    elapsed: seconds => `Прошло ${seconds} с`,
    loadingSources: "Ищем источники и сверяем с ними утверждения.",
    loadingStyle: "Оцениваем стиль текста. Проверка по источникам для этого текста недоступна.",
    started: "Проверка началась.",
  },
  uz: {
    errors: {
      cancelled: { title: "Tekshiruv to‘xtatildi", body: "Natijani kutishni to‘xtatdingiz." },
      timeout: { title: "Tekshiruv juda uzoq davom etdi", body: "Server o‘z vaqtida javob bermadi. Bir daqiqadan keyin qayta urinib ko‘ring." },
      network: { title: "Server bilan aloqa yo‘q", body: "Internet aloqasini tekshirib, qayta urinib ko‘ring." },
      "rate-limited": { title: "Qisqa vaqtda juda ko‘p tekshiruv", body: "Bir daqiqa kutib, qayta urinib ko‘ring." },
      rejected: { title: "So‘rov qabul qilinmadi", body: "Server bu matnni qabul qila olmadi. Sahifani yangilab, qayta urinib ko‘ring." },
      unavailable: { title: "Xizmat vaqtincha ishlamayapti", body: "Bu texnik nosozlik, matningizga baho emas. Keyinroq qayta urinib ko‘ring." },
    },
    serverWait: seconds => `Server keyingi tekshiruvdan oldin ${seconds} soniya kutishni so‘radi.`,
    retryIn: seconds => `${seconds} soniyadan keyin qayta urining`,
    dayUsedUp: {
      title: "Bugungi limit tugadi",
      body: time => `Hisobga kirmasangiz, bu limit bitta tarmoqdagi hamma uchun umumiy. Tekshiruvlar soat ${time} dan yana ishlaydi. Telegram botimizning limiti alohida.`,
    },
    textKept: "Matningiz maydonda saqlanib qoldi.",
    checkAgain: "Qayta tekshirish",
    stopWaiting: "Kutishni to‘xtatish",
    elapsed: seconds => `${seconds} soniya o‘tdi`,
    loadingSources: "Manbalar qidirilmoqda va da’volar ular bilan solishtirilmoqda.",
    loadingStyle: "Matn uslubi baholanmoqda. Bu matn uchun manbalar bo‘yicha tekshiruv mavjud emas.",
    started: "Tekshiruv boshlandi.",
  },
};
