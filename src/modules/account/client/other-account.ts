const NOTE = "rufact.other-account";

/** Somebody else has signed in since this page was opened, and the server did nothing. The page loads again and says so. */
export function reloadForOtherAccount() {
  try { sessionStorage.setItem(NOTE, "1"); } catch { /* Then the page loads without a word. */ }
  window.location.reload();
}

/** True once after such a reload. */
export function otherAccountNoted() {
  try {
    const noted = sessionStorage.getItem(NOTE) !== null;
    sessionStorage.removeItem(NOTE);
    return noted;
  } catch { return false; }
}
