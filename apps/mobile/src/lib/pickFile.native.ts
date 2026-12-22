/** Not on the phone: see pickFile.ts. */
export const canPickFile = false;

export const pickFile = (_accept: string): Promise<null> => Promise.resolve(null);
export const download = (_url: string): void => undefined;
