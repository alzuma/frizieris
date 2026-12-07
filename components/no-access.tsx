import Link from "next/link";

/**
 * The no-access screen (DEMO-3): what a refused customer sees in place of
 * the admin area, with a way back to their own area.
 */
export function NoAccess() {
  return (
    <div className="centered-screen">
      <div className="card forbidden-card">
        <div className="forbidden-code" aria-hidden="true">
          403
        </div>
        <span className="tag">Restricted</span>
        <h2>You do not have access to this area</h2>
        <p>
          The admin area is only available to barber shop administrators. Your
          account is a customer account, so this page and its actions are
          blocked.
        </p>
        <Link className="btn-ghost" href="/bookings">
          <span aria-hidden="true">&larr;</span> Back to My bookings
        </Link>
      </div>
    </div>
  );
}
