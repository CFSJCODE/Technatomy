import { redirect } from "next/navigation";
/** O protótipo do laboratório foi substituído pelo Studio. */
export default async function Page({ searchParams }: { searchParams: Promise<{ scene?: string }> }) {
  const { scene } = await searchParams;
  redirect(`/studio/demo/${scene && /^[a-z0-9-]+$/.test(scene) ? scene : "bldc-outrunner-2212"}`);
}
