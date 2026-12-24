/**
 * Lets everybody who asks the same thing at the same moment share one question. Only one question for each key is on its
 * way at a time. Whoever comes meanwhile waits and shares the next one: an answer to a question that was sent before
 * somebody came may be out of date for them, and its failure is not theirs.
 */
export function createSharedQuestions<Answer>() {
  const known = new Map<string, { last?: Promise<Answer>; waiting?: Promise<Answer> }>();
  return (key: string, ask: () => Promise<Answer>): Promise<Answer> => {
    const about = known.get(key) ?? {};
    known.set(key, about);
    if (about.waiting) return about.waiting;
    const before = about.last;
    const question = (async () => {
      await before?.catch(() => undefined);
      about.waiting = undefined;
      return ask();
    })();
    about.last = about.waiting = question;
    // Answers are not remembered: the key goes together with its last question.
    const forget = () => { if (about.last === question) known.delete(key); };
    question.then(forget, forget);
    return question;
  };
}
