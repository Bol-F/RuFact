/**
 * Lets everybody who asks the same thing at the same moment share one question. Only one question for each key is on its
 * way at a time. Whoever comes meanwhile waits and shares the next one: an answer to a question that was sent before
 * somebody came may be out of date for them, and its failure is not theirs. `ask` gets the items of all who share it.
 */
export function createSharedQuestions<Item, Answer>() {
  const known = new Map<string, { last?: Promise<Answer>; waiting?: { items: Item[]; answer: Promise<Answer> } }>();
  return (key: string, item: Item, ask: (items: Item[]) => Promise<Answer>): Promise<Answer> => {
    const about = known.get(key) ?? {};
    known.set(key, about);
    if (about.waiting) {
      about.waiting.items.push(item);
      return about.waiting.answer;
    }
    const before = about.last, items = [item];
    const question = (async () => {
      await before?.catch(() => undefined);
      about.waiting = undefined;
      return ask(items);
    })();
    about.last = question;
    about.waiting = { items, answer: question };
    // Answers are not remembered: the key goes together with its last question.
    const forget = () => { if (about.last === question) known.delete(key); };
    question.then(forget, forget);
    return question;
  };
}
