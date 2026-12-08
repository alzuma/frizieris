// The screens that read the service catalog or the specialists: both admin
// screens, the customer's service menu, the booking wizard and the booking
// history. A saved change revalidates exactly this set, so the change is
// visible everywhere at once. Called from the service and the specialist
// server actions (DEMO-5, DEMO-6); it is not a "use server" file, so the
// list has one home instead of a copy per action module.
import { revalidatePath } from "next/cache";

export function revalidateCatalog(): void {
  revalidatePath("/admin/services");
  revalidatePath("/admin/specialists");
  revalidatePath("/services");
  revalidatePath("/book");
  revalidatePath("/bookings");
}
