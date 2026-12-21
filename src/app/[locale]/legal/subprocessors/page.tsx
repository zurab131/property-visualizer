import { LegalDocument } from "@/components/legal/legal-document";

export default function Page({ params }: PageProps<"/[locale]/legal/subprocessors">) {
  return <LegalDocument params={params} doc="subprocessors" />;
}
