import { QUIZ_CARDS } from '../../../shared/activities/minigames';

export function correctAnswer(question: string): number {
  const card = QUIZ_CARDS.find((candidate) => candidate.question === question);
  if (!card) throw new Error(`Unknown question: ${question}`);
  return card.answer;
}
