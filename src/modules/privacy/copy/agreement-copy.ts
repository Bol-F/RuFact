import type { AppLocale } from "#src/shared/i18n/i18n.ts";

interface AgreementCopy {
  /** The words around the link in the label of the box. */
  label: [before: string, link: string, after: string];
  newTab: string;
  what: string;
  needed: string;
  problems: Record<"cookies" | "notice" | "busy" | "other", string>;
  takeBack: { title: string; text: string; button: string; question: string; yes: string; no: string; done: string; failed: string };
}

export const agreementCopy: Record<AppLocale, AgreementCopy> = {
  uz: {
    label: ["", "Maxfiylik siyosatiga", " roziman"], newTab: "(yangi oynada)",
    what: "Matnlaringiz tekshirish uchun tashqi qidiruv va AI xizmatlariga yuboriladi. Hisobga kirsangiz, tashriflaringiz, IP manzilingiz, qurilmangiz, tekshirgan matnlaringiz va AI chat suhbatlaringiz saqlanadi, sayt egasi ularni ko‘ra oladi. Matn va suhbatlarni saqlashni hisobingizda o‘chirib qo‘yishingiz mumkin.",
    needed: "Davom etish uchun shu katakni belgilang.",
    problems: {
      cookies: "Brauzer rozilikni saqlamadi. Shu sayt uchun cookie’larga ruxsat bering va katakni yana belgilang.",
      notice: "Bu sahifa ochilganidan keyin siyosat o‘zgardi. Sahifani yangilang, keyin katakni belgilang.",
      busy: "Bugun juda ko‘p urinish bo‘ldi. Toshkent vaqti bilan 05:00 dan keyin yana urinib ko‘ring.",
      other: "Rozilik saqlanmadi. Internetni tekshiring va katakni yana belgilang.",
    },
    takeBack: {
      title: "Rozilikni qaytarib olish",
      text: "Shundan keyin sayt qaytadan rozi bo‘lguningizcha matn tekshirmaydi va savollarga javob bermaydi. Bu brauzerda hisobga kirilgan bo‘lsa, rozilik shu hisob uchun ham bekor bo‘ladi: hisobdan chiqiladi, unda saqlangan matn va suhbatlar darhol, qolgan yozuvlar esa 30 kundan keyin o‘chiriladi. Hisob rasmi va botdagi sozlamalar ham o‘chsin desangiz, hisobni o‘chiring.",
      button: "Rozilikni qaytarib olish", question: "Rozilik qaytarib olinsinmi? Saqlangan matnlarni tiklab bo‘lmaydi.", yes: "Ha, qaytarib olaman", no: "Bekor qilish",
      done: "Rozilik qaytarib olindi.", failed: "Amal bajarilmadi. Birozdan keyin qayta urinib ko‘ring.",
    },
  },
  ru: {
    label: ["Принимаю ", "политику конфиденциальности", ""], newTab: "(в новой вкладке)",
    what: "Тексты для проверки отправляются внешним сервисам поиска и ИИ. Если вы войдёте в аккаунт, сохраняются ваши посещения, IP-адрес, устройство, проверенные тексты и разговоры в AI-чате, и их может видеть владелец сайта. Сохранение текстов и разговоров можно выключить в аккаунте.",
    needed: "Отметьте это поле, чтобы продолжить.",
    problems: {
      cookies: "Браузер не сохранил согласие. Разрешите cookie для этого сайта и отметьте поле ещё раз.",
      notice: "Политика изменилась после того, как вы открыли страницу. Обновите страницу и отметьте поле.",
      busy: "Сегодня было слишком много попыток. Попробуйте после 05:00 по Ташкенту.",
      other: "Согласие не сохранилось. Проверьте интернет и отметьте поле ещё раз.",
    },
    takeBack: {
      title: "Отзыв согласия",
      text: "После этого сайт не проверяет тексты и не отвечает на вопросы, пока вы не согласитесь снова. Если в этом браузере выполнен вход в аккаунт, согласие отзывается и для него: будет выполнен выход, сохранённые в нём тексты и разговоры удалятся сразу, а остальные записи — через 30 дней. Чтобы удалить также аватар и настройки в боте, удалите аккаунт.",
      button: "Отозвать согласие", question: "Отозвать согласие? Вернуть сохранённые тексты будет нельзя.", yes: "Да, отозвать", no: "Отмена",
      done: "Согласие отозвано.", failed: "Не получилось. Попробуйте ещё раз чуть позже.",
    },
  },
  en: {
    label: ["I agree to the ", "privacy policy", ""], newTab: "(opens in a new tab)",
    what: "Texts you check are sent to outside search and AI services. If you sign in, your visits, IP address, device, checked texts and AI chats are saved, and the site’s owner can see them. You can switch off saving texts and chats in your account.",
    needed: "Tick this box to continue.",
    problems: {
      cookies: "Your browser didn’t save the agreement. Allow cookies for this site and tick the box again.",
      notice: "The policy has changed since you opened this page. Reload the page, then tick the box.",
      busy: "Too many tries today. Try again after 05:00 Tashkent time.",
      other: "The agreement wasn’t saved. Check your connection and tick the box again.",
    },
    takeBack: {
      title: "Taking your agreement back",
      text: "After that the site checks no texts and answers no questions until you agree again. If an account is signed in in this browser, its agreement ends too: it is signed out here, the texts and chats saved in it are deleted at once, and the other records after 30 days. To delete your picture and bot settings too, delete the account.",
      button: "Take the agreement back", question: "Take your agreement back? Saved texts can’t be brought back.", yes: "Yes, take it back", no: "Cancel",
      done: "Your agreement is taken back.", failed: "That didn’t work. Try again in a little while.",
    },
  },
};
