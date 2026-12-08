import Link from "next/link";

export default function Home() {
  return (
    <div className="home">
      <section className="hero">
        <p className="kicker">The neighborhood barbershop</p>
        <h1>Welcome to Frizieris</h1>
        <p className="tagline">
          A barber shop for the neighborhood, and for the demo.
        </p>
      </section>

      <section className="tiles">
        <Link className="tile" href="/services">
          <span className="tile-icon" aria-hidden="true">
            &#10022;
          </span>
          <h2>Services</h2>
          <p>The full menu, from a classic cut to colour, with each one&rsquo;s time and price.</p>
        </Link>

        <Link className="tile" href="/book">
          <span className="tile-icon" aria-hidden="true">
            &#9201;
          </span>
          <h2>Book an appointment</h2>
          <p>Pick a service and a specialist, then take the first free time of the month.</p>
        </Link>

        <Link className="tile" href="/bookings">
          <span className="tile-icon" aria-hidden="true">
            &#9745;
          </span>
          <h2>My bookings</h2>
          <p>Everything you have booked, with the times and the person who takes you.</p>
        </Link>
      </section>
    </div>
  );
}
