import type { QuestionQueueDTO } from "@forget-me-not/schema";

/** How many questions the assistant has: the ones about single entries, and one for each tag that may fit older ones. */
export const countQuestions = ({ questions, older }: QuestionQueueDTO): number => questions.length + older.length;
