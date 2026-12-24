/** What the site says in place of a page: `missing` for an unknown address, `failed` for a page that broke. */
export const errorCopy = {
  uz: {
    missing: { title: "Sahifa topilmadi", text: "Havola eskirgan yoki manzil xato yozilgan bo‘lishi mumkin." },
    failed: { title: "Sahifa ochilmadi", text: "Saytda xatolik yuz berdi yoki aloqa uzildi. Qayta urinib ko‘ring." },
    again: "Qayta urinish", check: "Matnni tekshirish",
  },
  ru: {
    missing: { title: "Страница не найдена", text: "Возможно, ссылка устарела или в адресе ошибка." },
    failed: { title: "Страница не открылась", text: "На сайте произошла ошибка или пропала связь. Попробуйте ещё раз." },
    again: "Попробовать снова", check: "Проверить текст",
  },
  en: {
    missing: { title: "Page not found", text: "The link may be old, or the address may have a typo." },
    failed: { title: "This page did not open", text: "Something went wrong on the site, or the connection dropped. Please try again." },
    again: "Try again", check: "Check a text",
  },
};
