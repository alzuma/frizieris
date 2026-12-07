import type { Metadata } from "next";
import { NoAccess } from "@/components/no-access";

export const metadata: Metadata = {
  title: "No access",
};

export default async function NoAccessPage() {
  return <NoAccess />;
}
