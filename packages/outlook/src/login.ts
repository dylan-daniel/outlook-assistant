import type { AccountKind } from "./account-kind.js";
import { captureSession } from "./capture.js";
import { type AccountInfo, accountOf, saveSession } from "./session.js";

/** Options for {@link login}. */
export interface LoginOptions {
    /** Where to save the captured session JSON. */
    sessionPath: string;
    /** Which sign-in page to open first; defaults to work or school. */
    accountKind?: AccountKind;
    /** Browser channel such as "chrome" or "msedge"; defaults to Chrome. */
    browserChannel?: string;
    /** How long to wait for the person to finish signing in; default 5 minutes. */
    timeoutMs?: number;
}

/**
 * Launches a visible browser, waits while the person signs in, saves the captured session to
 * `sessionPath` and resolves with the account that signed in.
 */
export async function login(options: LoginOptions): Promise<AccountInfo> {
    const session = await captureSession({
        ...(options.accountKind === undefined ? {} : { accountKind: options.accountKind }),
        ...(options.browserChannel === undefined ? {} : { browserChannel: options.browserChannel }),
        ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
    await saveSession(options.sessionPath, session);
    return accountOf(session);
}
