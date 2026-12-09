// The screens that read the service catalog, the specialists, the
// working-hours configuration or the confirmed bookings: the four admin
// screens, the customer's service menu, the booking wizard and the booking
// history. A saved change revalidates exactly this set, so the change is
// visible everywhere at once. Called from the service, the specialist, the
// working-hours and the booking server actions (DEMO-5, DEMO-6, DEMO-7,
// DEMO-8); it is not a "use server" file, so the list has one home instead of
// a copy per action module.
import { revalidatePath } from "next/cache";

export function revalidateCatalog(): void {
  revalidatePath("/admin/services");
  revalidatePath("/admin/specialists");
  revalidatePath("/admin/working-hours");
  revalidatePath("/admin/bookings");
  revalidatePath("/services");
  revalidatePath("/book");
  revalidatePath("/bookings");
}
