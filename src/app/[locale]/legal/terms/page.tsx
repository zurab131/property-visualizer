import { LegalDocument } from "@/components/legal/legal-document";

export default function Page({ params }: PageProps<"/[locale]/legal/terms">) {
  return <LegalDocument params={params} doc="terms" />;
}
