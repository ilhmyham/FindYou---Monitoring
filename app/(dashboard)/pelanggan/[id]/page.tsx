import { notFound } from "next/navigation";
import { requireWebPageSession, WEB_ROLES } from "@/lib/auth/guards";
import { getCustomerDetail } from "@/lib/customers/queries";
import { CustomerDetailClient } from "@/components/customers/customer-detail-client";

function parseId(raw: string): number | null {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

function sanitizeReturnTo(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return "/pelanggan";
  if (
    (value.startsWith("/pelanggan") || value.startsWith("/pengesahan")) &&
    !value.startsWith("//")
  ) {
    return value;
  }
  return "/pelanggan";
}

export default async function CustomerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await requireWebPageSession(WEB_ROLES);
  const { id: rawId } = await params;
  const sp = await searchParams;

  const customerId = parseId(rawId);
  if (!customerId) {
    notFound();
  }

  const detail = await getCustomerDetail(session.user, customerId);
  if (!detail) {
    notFound();
  }

  const returnTo = sanitizeReturnTo(sp.returnTo);
  const googleMapsApiKey =
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim() || null;

  return (
    <CustomerDetailClient
      initialData={detail}
      returnTo={returnTo}
      googleMapsApiKey={googleMapsApiKey}
    />
  );
}
