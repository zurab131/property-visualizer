import { LegalDocument } from "@/components/legal/legal-document";

export default function Page({ params }: PageProps<"/[locale]/legal/privacy">) {
  return <LegalDocument params={params} doc="privacy" />;
}
