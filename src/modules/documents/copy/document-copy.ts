import type { AppLocale } from "#src/shared/i18n/i18n.ts";

/** What a visitor reads when the server refuses an upload because there were too many. */
export const tooManyUploads: Record<AppLocale, { soon: string; until: (time: string) => string }> = {
  uz: {
    soon: "Qisqa vaqtda juda ko‘p fayl yuklandi. Bir daqiqadan keyin qayta urinib ko‘ring.",
    until: time => `Fayllar uchun bugungi limit tugadi. Hisobga kirmasangiz, u bitta tarmoqdagi hamma uchun umumiy. Fayllarni soat ${time} dan yana yuklash mumkin. Hozircha matnni maydonga joylashtiring.`,
  },
  ru: {
    soon: "Слишком много файлов подряд. Повторите через минуту.",
    until: time => `Лимит файлов на сегодня исчерпан. Без входа в аккаунт он общий для всех в одной сети. Загружать файлы снова можно будет в ${time}. Пока вставьте текст в поле.`,
  },
  en: {
    soon: "Too many files in a short time. Try again in a minute.",
    until: time => `Today’s limit for files is used up. Without signing in, everyone on the same network shares it. You can upload files again at ${time}. Until then, paste the text into the field.`,
  },
};
