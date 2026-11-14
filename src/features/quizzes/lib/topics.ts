/** The quiz's topics: the item's own list, else the distinct topics of its questions (in question order). Pure. */
export function quizTopicIds(
  itemTopicIds: readonly string[],
  questions: readonly { topicId: string | null }[],
): string[] {
  if (itemTopicIds.length) return [...new Set(itemTopicIds)];
  return [...new Set(questions.flatMap((q) => (q.topicId ? [q.topicId] : [])))];
}
