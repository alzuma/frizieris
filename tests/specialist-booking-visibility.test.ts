// @vitest-environment jsdom
// DEMO-6 (P4): the customer booking flow follows the administrator's
// changes - the test plan's T17, pinned as two tests, one per half of its
// sentence. The flow itself does not change - step 2 of /book already
// selects the active specialists associated with the chosen service - so
// this file pins, through the flow, that every administrator action lands:
//
//   T17a after creating a specialist with services, step 2 lists them for
//        each associated service and for no other
//   T17b after editing a specialist's services, deactivating one, managing
//        a service's specialists, and deleting a free specialist, step 2
//        reflects each change on the next visit, keeps its existing empty
//        message for a service no active specialist offers, and the flow's
//        visible structure is unchanged
//
// Harness: the jsdom + mocked next/headers setup of the admin screen tests
// (a signed-in administrator drives the specialist actions), and the
// direct page render of tests/customer-screens.test.ts for the flow - the
// flow is anonymous until confirm, so no customer session is needed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const h = vi.hoisted(() => ({ cookieJar: new Map<string, string>() }));

vi.mock("next/headers", () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => {
        const value = h.cookieJar.get(name);
        return value === undefined ? undefined : { name, value };
      },
      set: (name: string, value: string) => {
        h.cookieJar.set(name, value);
      },
      delete: (name: string) => {
        h.cookieJar.delete(name);
      },
      has: (name: string) => h.cookieJar.has(name),
    }),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  usePathname: () => "/",
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

vi.mock("next/server", () => ({ connection: () => Promise.resolve({ close: vi.fn() }) }));

import { getDb, closeDb } from "../lib/db";
import { signIn } from "../lib/auth";
import {
  createSpecialist,
  deleteSpecialist,
  manageServiceSpecialists,
  manageSpecialistServices,
  toggleSpecialist,
  type SpecialistState,
} from "../lib/specialists";

// Seeded ids (migrations 003 and 004).
const HAIRCUT = "9a1b2c3d-0001-4a6b-8c7d-0a1b2c3d4e01";
const STYLING = "9a1b2c3d-0006-4a6b-8c7d-0a1b2c3d4e06";
const COLOUR = "9a1b2c3d-0004-4a6b-8c7d-0a1b2c3d4e04";
const KIDS = "9a1b2c3d-0005-4a6b-8c7d-0a1b2c3d4e05";
const JANIS = "5e6f7a8b-0111-4c6d-8a7e-2c3d4e5f6a11";
const MARIS = "5e6f7a8b-0122-4c6d-8a7e-2c3d4e5f6a22";
const EDGARS = "5e6f7a8b-0133-4c6d-8a7e-2c3d4e5f6a33";

let dir: string;

function formData(fields: Record<string, string>, multi: Record<string, string[]> = {}): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  for (const [name, values] of Object.entries(multi)) for (const value of values) data.append(name, value);
  return data;
}

const noState: SpecialistState = { ok: false, error: null };

async function signedInAdmin(): Promise<void> {
  await expect(
    signIn({ error: null }, formData({ email: "kristaps@example.com", password: "kristaps" })),
  ).rejects.toThrow();
}

// The customer's booking flow, rendered straight at a step the way
// customer-screens.test.ts does it. Each call replaces the previous render,
// as a new visit would.
function renderBook(searchParams: Record<string, string> = {}) {
  cleanup();
  return import("../app/book/page")
    .then((m) => m.default({ params: Promise.resolve({}), searchParams: Promise.resolve(searchParams) }))
    .then(render);
}

// The names step 2 currently lists for a service, in render order.
async function step2Names(serviceId: string): Promise<string[]> {
  await renderBook({ service: serviceId });
  return Array.from(document.querySelectorAll(".choice-specialist .choice-title")).map((el) =>
    el.textContent?.trim() ?? "",
  );
}

beforeEach(() => {
  closeDb();
  dir = mkdtempSync(path.join(tmpdir(), "frizieris-booking-spec-"));
  process.env.FRIZIERIS_DB_PATH = path.join(dir, "booking.db");
  h.cookieJar.clear();
});

afterEach(() => {
  closeDb();
  cleanup();
  delete process.env.FRIZIERIS_DB_PATH;
  rmSync(dir, { recursive: true, force: true });
});

// T17a ---------------------------------------------------------------
describe("step 2 follows the creation of a specialist", () => {
  it("lists the new specialist for each associated service and for no other", async () => {
    await signedInAdmin();

    const created = await createSpecialist(
      noState,
      formData(
        { fullName: "Rūta Bērze", email: "ruta@example.com", password: "ruta1234", bio: "", active: "on" },
        { serviceIds: [HAIRCUT, KIDS] },
      ),
    );
    expect(created.ok).toBe(true);

    // Haircut (three seeded specialists) gains Rūta; Kids haircut (Edgars
    // alone) gains Rūta; Colour (Māris alone) does not.
    expect(await step2Names(HAIRCUT)).toEqual([
      "Edgars Liepa",
      "J\u0101nis Ozols",
      "M\u0101ris Kalni\u0146\u0161",
      "R\u016Bta B\u0113rze",
    ]);
    expect(await step2Names(KIDS)).toEqual(["Edgars Liepa", "R\u016Bta B\u0113rze"]);
    expect(await step2Names(COLOUR)).toEqual(["M\u0101ris Kalni\u0146\u0161"]);
  });
});

// T17b ---------------------------------------------------------------
describe("step 2 follows every other administrator change", () => {
  it("reflects service edits, deactivation, per-service management, and deletion of a free specialist, keeping its empty state and structure", async () => {
    await signedInAdmin();

    // Editing a specialist's services: Janis stops offering Styling.
    let state = await manageSpecialistServices(noState, formData({ specialistId: JANIS }, { serviceIds: [HAIRCUT] }));
    expect(state.ok).toBe(true);
    expect(await step2Names(STYLING)).toEqual(["M\u0101ris Kalni\u0146\u0161"]);

    // Deactivating Māris leaves Colour without any active offerer: the
    // flow's existing empty message, under the same step-2 heading.
    state = await toggleSpecialist(noState, formData({ specialistId: MARIS }));
    expect(state.ok).toBe(true);
    await renderBook({ service: COLOUR });
    expect(screen.getByRole("heading", { level: 1, name: "Choose a specialist" })).toBeTruthy();
    expect(screen.getByText("No specialists offer Colour right now.")).toBeTruthy();

    // Reactivating him brings the name back.
    state = await toggleSpecialist(noState, formData({ specialistId: MARIS }));
    expect(state.ok).toBe(true);
    expect(await step2Names(COLOUR)).toEqual(["M\u0101ris Kalni\u0146\u0161"]);

    // Managing a service's specialists from the other side: nobody offers
    // Kids haircut anymore, then Edgars does again.
    state = await manageServiceSpecialists(noState, formData({ serviceId: KIDS }, { specialistIds: [] }));
    expect(state.ok).toBe(true);
    await renderBook({ service: KIDS });
    expect(screen.getByText("No specialists offer Kids haircut right now.")).toBeTruthy();
    state = await manageServiceSpecialists(noState, formData({ serviceId: KIDS }, { specialistIds: [EDGARS] }));
    expect(state.ok).toBe(true);
    expect(await step2Names(KIDS)).toEqual(["Edgars Liepa"]);

    // Deleting a specialist with no services and no bookings leaves every
    // step-2 list exactly as it was.
    const created = await createSpecialist(
      noState,
      formData({ fullName: "Ieva Kalna", email: "ieva@example.com", password: "ieva1234", bio: "", active: "on" }),
    );
    expect(created.ok).toBe(true);
    const ieva = (
      getDb().prepare("SELECT id FROM Specialist WHERE full_name = ?").get("Ieva Kalna") as { id: string }
    ).id;
    state = await deleteSpecialist(noState, formData({ specialistId: ieva }));
    expect(state.ok).toBe(true);
    expect(await step2Names(HAIRCUT)).toEqual([
      "Edgars Liepa",
      "J\u0101nis Ozols",
      "M\u0101ris Kalni\u0146\u0161",
    ]);

    // The flow's visible structure is unchanged: step 1 still shows every
    // active service as a choice.
    await renderBook({});
    expect(screen.getByRole("heading", { level: 1, name: "Choose a service" })).toBeTruthy();
    expect(document.querySelectorAll(".choice").length).toBe(6);
  });
});
