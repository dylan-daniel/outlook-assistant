export type { AccountKind } from "./account-kind.js";
export { AuthFailedError, AuthRequiredError, AuthUnavailableError, OwaError } from "./errors.js";
export { login, type LoginOptions } from "./login.js";
export {
    createMailClient,
    type ListMessagesOptions,
    type MailAddress,
    type MailClient,
    type MailFolder,
    type MailMessage,
} from "./mail-client.js";
export {
    type AccountInfo,
    getStatus,
    loadSession,
    type SessionStatus,
    signOut,
    type StoredSession,
} from "./session.js";
