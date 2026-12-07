import * as pathInternal from './path-internal';

export const home = () => pathInternal.home();
export const meeting = (id: string) => pathInternal.meeting(id);
export const storage = () => pathInternal.storage();
export const login = () => pathInternal.login();
export const recover = () => pathInternal.recover();
export const reset = () => pathInternal.reset();
export const setup = () => pathInternal.setup();
export const connect = () => pathInternal.connect();
export const devices = () => pathInternal.devices();
export const device = (id: string) => pathInternal.device(id);
export const assistants = () => pathInternal.assistants();
export const assistant = (clientId: string) => pathInternal.assistant(clientId);
export const account = () => pathInternal.account();
