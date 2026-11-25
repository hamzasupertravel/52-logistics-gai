import { redirect } from 'next/navigation';
import { getCurrentSessionContext } from '@/lib/auth/guards';
import { getDriverProfileData } from '@/lib/portal/data';
import { ProfileEditor } from '@/components/portal/ProfileEditor';

export const dynamic = 'force-dynamic';

export default async function PortalProfilePage() {
  const { session } = await getCurrentSessionContext();
  if (!session) redirect('/auth');

  const data = await getDriverProfileData(session);
  const profile = data?.profile;
  const driver = data?.driver;
  const emergency = (driver?.emergency_contact || {}) as {
    name?: string;
    relationship?: string;
    phone?: string;
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#DDD9CF] pb-4">
        <p className="font-mono text-xs uppercase text-[#5C586E]">Driver Account</p>
        <h1 className="font-display-italic mt-1 text-3xl uppercase text-[#200C78]">
          My Profile
        </h1>
      </div>

      <section className="border border-[#DDD9CF] bg-[#FFFFFF] p-6">
        <h2 className="text-base font-semibold text-[#0E0B1F]">
          Employment &amp; Portal Identity (Read-Only)
        </h2>
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs font-semibold uppercase text-[#5C586E]">Account Email</dt>
            <dd className="mt-1 font-mono text-xs text-[#0E0B1F]">{profile?.email || session.email}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase text-[#5C586E]">Assigned Terminal</dt>
            <dd className="mt-1 text-xs font-medium text-[#0E0B1F]">
              {driver?.terminal || 'FedEx – Harrisburg, Terminal 170'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase text-[#5C586E]">Role &amp; Status</dt>
            <dd className="mt-1 font-mono text-xs uppercase text-[#15803D]">
              {session.role.replace('_', ' ')} · {profile?.account_status || 'active'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold uppercase text-[#5C586E]">Employee Code / Hire Date</dt>
            <dd className="mt-1 font-mono text-xs text-[#0E0B1F] tabular-nums">
              {driver?.employee_code || 'Assigned at Dispatch'} · {driver?.hire_date || 'On File'}
            </dd>
          </div>
        </dl>
      </section>

      <ProfileEditor
        initialFullName={profile?.full_name || session.fullName || ''}
        initialPreferredName={profile?.preferred_name || session.preferredName || ''}
        initialPhone={profile?.phone || ''}
        initialEmergencyContact={{
          name: emergency.name || '',
          relationship: emergency.relationship || '',
          phone: emergency.phone || '',
        }}
      />
    </div>
  );
}
