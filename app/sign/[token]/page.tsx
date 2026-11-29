import { AgreementSignClient } from "../_components/agreement-sign-client";

export const metadata = { title: "Sign agreement - NXRENT" };

export default async function AgreementSignPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <AgreementSignClient token={token} />;
}
