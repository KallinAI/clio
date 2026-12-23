/** Not in the app on a phone: see pickFile.ts. */
export const canPickFile = false;

export const pickFile = (_accept: string): Promise<null> => Promise.resolve(null);
export const pickTimeline = (_onPicked: () => void): Promise<null> => Promise.resolve(null);
export const download = (_url: string): void => undefined;
