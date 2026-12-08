import { useParams } from 'react-router-dom';
import { UpiCheckout } from '@settleupi/react';
import { API_BASE } from '../api';
import { BrandName } from '../components/Brand';

/** The payer page: no sidebar, no auth. Anyone with the link can see only the public payment fields. */
export function PublicPayPage() {
  const { slug = '' } = useParams();
  return (
    <main className="pay-page">
      <div className="pay-page__inner">
        <UpiCheckout slug={slug} baseUrl={API_BASE} />
        <footer className="pay-page__footer">
          <span>Payments go straight to the merchant&apos;s own UPI ID.</span>
          <BrandName />
        </footer>
      </div>
    </main>
  );
}
