/** Meetings, the landing page. */
export const home = () => '/';
/** One meeting: its header, timeline and transcript. */
export const meeting = (id: string) => `/meetings/${encodeURIComponent(id)}`;
/** The route pattern for `meeting`. */
export const meetingPattern = () => '/meetings/:id';
/** What the vault holds, and the reprocessing queue. */
export const storage = () => '/storage';
export const login = () => '/login';
/** Forgot password: sign in with a recovery code and choose a new password (Task 13). */
export const recover = () => '/recover';
/** Lost everything: the keys-lost reset that deletes the library (Task 13). */
export const reset = () => '/reset';
/** First run: a fresh vault with no library creates one from the browser. */
export const setup = () => '/setup';
/** OAuth consent for an MCP assistant (spec §10): the authorize endpoint sends the browser here. */
export const connect = () => '/connect';
/** The Macs enrolled in the library. */
export const devices = () => '/devices';
/** One Mac: its card and activity log. */
export const device = (id: string) => `/devices/${encodeURIComponent(id)}`;
/** The route pattern for `device`. */
export const devicePattern = () => '/devices/:id';
/** The AI assistants connected through MCP. */
export const assistants = () => '/assistants';
/** One assistant's activity log. */
export const assistant = (clientId: string) => `/assistants/${encodeURIComponent(clientId)}`;
/** The route pattern for `assistant`. */
export const assistantPattern = () => '/assistants/:clientId';
/** The owner's keys: password, recovery codes, Secret Key; and sign out. */
export const account = () => '/account';
