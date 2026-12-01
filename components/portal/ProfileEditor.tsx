'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';

interface ProfileEditorProps {
  initialFullName: string;
  initialPreferredName: string;
  initialPhone: string;
  initialEmergencyContact: {
    name: string;
    relationship: string;
    phone: string;
  };
}

export function ProfileEditor({
  initialFullName,
  initialPreferredName,
  initialPhone,
  initialEmergencyContact,
}: ProfileEditorProps) {
  const router = useRouter();
  const [fullName, setFullName] = useState(initialFullName);
  const [preferredName, setPreferredName] = useState(initialPreferredName);
  const [phone, setPhone] = useState(initialPhone);
  const [emergencyName, setEmergencyName] = useState(initialEmergencyContact.name);
  const [emergencyRelationship, setEmergencyRelationship] = useState(
    initialEmergencyContact.relationship
  );
  const [emergencyPhone, setEmergencyPhone] = useState(initialEmergencyContact.phone);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSaving(true);

    try {
      const res = await fetch('/api/portal/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          preferredName,
          phone,
          emergencyContact: {
            name: emergencyName,
            relationship: emergencyRelationship,
            phone: emergencyPhone,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Unable to update profile.');
      }
      toast.success('Profile and emergency contact saved.');
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6 border border-[#DDD9CF] bg-[#FFFFFF] p-6">
      <div>
        <h2 className="text-base font-semibold text-[#0E0B1F]">
          Personal &amp; Emergency Contact Information
        </h2>
        <p className="mt-1 text-sm text-[#5C586E]">
          Keep your phone number and emergency contact current for Terminal 170 and Terminal 176
          dispatch and safety coordination.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="profile-full-name" className="block text-sm font-medium text-[#0E0B1F]">
            Full Legal Name
          </label>
          <input
            id="profile-full-name"
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="mt-1.5 w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#0E0B1F] focus:border-[#200C78] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="profile-preferred-name" className="block text-sm font-medium text-[#0E0B1F]">
            Preferred Name (Optional)
          </label>
          <input
            id="profile-preferred-name"
            type="text"
            value={preferredName}
            onChange={(e) => setPreferredName(e.target.value)}
            className="mt-1.5 w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#0E0B1F] focus:border-[#200C78] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="profile-phone" className="block text-sm font-medium text-[#0E0B1F]">
            Mobile Phone Number
          </label>
          <input
            id="profile-phone"
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="717-555-0100"
            className="mt-1.5 w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#0E0B1F] focus:border-[#200C78] focus:outline-none"
          />
        </div>
      </div>

      <div className="border-t border-[#DDD9CF] pt-5">
        <h3 className="text-sm font-semibold text-[#0E0B1F]">Emergency Contact</h3>
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="ec-name" className="block text-sm font-medium text-[#0E0B1F]">
              Contact Full Name
            </label>
            <input
              id="ec-name"
              type="text"
              required
              value={emergencyName}
              onChange={(e) => setEmergencyName(e.target.value)}
              className="mt-1.5 w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#0E0B1F] focus:border-[#200C78] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="ec-rel" className="block text-sm font-medium text-[#0E0B1F]">
              Relationship
            </label>
            <input
              id="ec-rel"
              type="text"
              required
              value={emergencyRelationship}
              onChange={(e) => setEmergencyRelationship(e.target.value)}
              placeholder="Spouse, Parent, Sibling"
              className="mt-1.5 w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#0E0B1F] focus:border-[#200C78] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="ec-phone" className="block text-sm font-medium text-[#0E0B1F]">
              Emergency Phone
            </label>
            <input
              id="ec-phone"
              type="tel"
              required
              value={emergencyPhone}
              onChange={(e) => setEmergencyPhone(e.target.value)}
              placeholder="717-555-0199"
              className="mt-1.5 w-full border border-[#DDD9CF] bg-[#FFFFFF] px-3 py-2.5 text-sm text-[#0E0B1F] focus:border-[#200C78] focus:outline-none"
            />
          </div>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="border border-[#B91C1C]/30 bg-[#FEF2F2] px-3 py-2 text-sm text-[#B91C1C]">
          {errorMsg}
        </div>
      )}

      <button
        type="submit"
        disabled={saving}
        className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap bg-[#200C78] px-5 py-2.5 text-sm font-semibold text-[#F7F6F2] transition-colors hover:bg-[#2C1299] disabled:opacity-50"
      >
        {saving ? 'Saving Changes...' : 'Save Profile Changes'}
      </button>
    </form>
  );
}
