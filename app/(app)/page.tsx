import { NewDeck } from "@/components/NewDeck";
import { listPrograms } from "@/lib/queries";

export const dynamic = "force-dynamic"; // newly added Programs must show on the next visit

export default async function Home() {
  return <NewDeck inrRate={Number(process.env.INR_RATE ?? 95)} programs={await listPrograms()} />;
}
