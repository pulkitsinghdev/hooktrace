// Shared by the server and the sign-in form. Browsers compile pattern with the v flag, so the hyphen must be escaped.
export const loginPattern=String.raw`[a-zA-Z0-9_.\-]{3,48}`
