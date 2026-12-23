import type { QuestionQueueDTO } from "@clio/schema";

/** How many questions Clio has: the ones about single entries, and one for each tag that may fit older ones. */
export const countQuestions = ({ questions, older }: QuestionQueueDTO): number => questions.length + older.length;
