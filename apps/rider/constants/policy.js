// NodeLink Global Service Rider Risk & Conduct Policy
// Must-read for riders • Version 1.0 • September 2026 • Not legal advice

export const RIDER_POLICY_VERSION = '1.0';
export const RIDER_POLICY_EFFECTIVE_DATE = 'September 2026';

export const SHORT_CHECKBOX_DECLARATION =
  'I confirm my ID and bike details are true. I will refuse cash, weapons, drugs, and unsafe loads. I will photograph the sealed parcel at pickup, keep GPS on during a job, and complete delivery only with the receiver OTP. I will not ride while drunk or drugged. I understand theft or absconding can be reported to the police and my guarantor.';

export const POLICY_SECTIONS = [
  {
    id: 'intro',
    title: 'Independent Motorcycle Partner Notice',
    icon: 'briefcase-outline',
    badge: 'Relationship',
    badgeColor: '#3B82F6',
    summary:
      'By registering on the NodeLink rider app you accept this policy. You are an independent motorcycle partner. NodeLink matches you with parcel jobs. NodeLink does not employ you as a staff rider unless a separate contract says so. This document is for riders only. Have a lawyer review it before it becomes binding Terms.',
    bullets: [],
  },
  {
    id: 'who_may_go_online',
    title: '1. Who May Go Online & Verification Standards',
    icon: 'finger-print-outline',
    badge: 'KYC & KYV',
    badgeColor: '#10B981',
    summary:
      'You cannot accept paid jobs until verification is complete. Going online with a fake or borrowed identity is grounds for a permanent ban.',
    bullets: [
      {
        title: 'Identity (KYC)',
        text: 'NIN or driver’s licence or voter’s card, plus a live selfie that matches the ID. Phone number you control.',
      },
      {
        title: 'Address',
        text: 'Residential address that can be checked. Utility bill or equivalent if support asks.',
      },
      {
        title: 'Vehicle (KYV)',
        text: 'Bike registration, roadworthiness where required, insurance if required for commercial use, and clear photos of the bike (plate visible).',
      },
      {
        title: 'Guarantor',
        text: 'At least one verifiable guarantor (name, phone, address, relationship). Two-wheeler = one guarantor.',
      },
      {
        title: 'Fitness to Ride',
        text: 'Valid licence class for a motorcycle. You must be fit and not under alcohol or drugs when online. NodeLink may re-check documents at any time. Expired papers take you offline until renewed.',
      },
    ],
  },
  {
    id: 'jobs_you_must_refuse',
    title: '2. Prohibited Items: Jobs You Must Refuse',
    icon: 'ban-outline',
    badge: 'Zero Tolerance',
    badgeColor: '#EF4444',
    summary:
      'If the parcel looks banned, you cancel as POLICY_REFUSAL, take no cash side deal, and report in the app. Do not deliver it “as a favour”.',
    bullets: [
      {
        title: 'Weapons & Ammunition',
        text: 'Weapons, explosives, ammunition, or fireworks of any description.',
      },
      {
        title: 'Illegal Narcotics',
        text: 'Illegal drugs or what you reasonably believe is an illegal substance.',
      },
      {
        title: 'Physical Cash',
        text: 'Cash or large foreign currency handed over as the “parcel”.',
      },
      {
        title: 'Flammables & Corrosives',
        text: 'Fuel, gas cylinders, open chemicals, or anything that can burn or leak on the bike.',
      },
      {
        title: 'Stolen Goods',
        text: 'Stolen goods if the sender says so or the circumstance is obviously criminal.',
      },
      {
        title: 'Unsealed Items',
        text: 'Unsealed bags the sender will not close. You may look at an unsealed item only to check it is not banned. You do not search a sealed parcel.',
      },
      {
        title: 'Overweight Loads',
        text: 'Loads above 50 kg chargeable weight, or that cannot be tied safely on the bike.',
      },
      {
        title: 'Circumvention Attempts',
        text: 'A sender who asks you to skip OTP, hide the item, or switch off tracking.',
      },
    ],
  },
  {
    id: 'chain_of_custody',
    title: '3. Chain of Custody (Protecting Yourself)',
    icon: 'git-network-outline',
    badge: 'Evidence',
    badgeColor: '#8B5CF6',
    summary:
      'Always follow the verified chain of custody protocol from pickup to drop-off.',
    bullets: [
      {
        title: 'Confirm Sender',
        text: 'Arrive at the pickup pin. Confirm sender name in the app.',
      },
      {
        title: 'Photograph at Pickup',
        text: 'Take clear photo(s) of the sealed parcel before you leave. That photo is your proof of condition at pickup.',
      },
      {
        title: 'Do Not Tamper',
        text: 'Do not open a sealed parcel unless support instructs you after a safety flag.',
      },
      {
        title: 'Keep in Sight',
        text: 'Keep the parcel in your sight. Do not leave it with an unverified third party.',
      },
      {
        title: 'Mandatory Receiver OTP',
        text: 'At drop-off, the receiver provides the 6-digit OTP sent to their phone. You mark Delivered only after OTP succeeds.',
      },
      {
        title: 'Exceptions Protocol',
        text: 'If there is no OTP (ops exception), take a drop-off photo and receiver name as support requires.',
      },
      {
        title: 'No Dumping',
        text: 'If the receiver refuses the parcel, do not dump it. Use Return / Support in the app.',
      },
      {
        title: 'No Subcontracting',
        text: 'You may not subcontract the job to an unverified person.',
      },
    ],
  },
  {
    id: 'safety_and_standards',
    title: '4. Safety & Riding Standards',
    icon: 'shield-outline',
    badge: 'Road Safety',
    badgeColor: '#0EA5E9',
    summary:
      'Zero tolerance for alcohol or narcotics while online or on a job. First proven case = permanent removal.',
    bullets: [
      {
        title: 'Protective Gear',
        text: 'Helmet on. Ride within traffic law. You pay your own traffic fines.',
      },
      {
        title: 'Live GPS Broadcast',
        text: 'Share live location while on a job. Turning GPS off mid-job can freeze your account.',
      },
      {
        title: 'No Extra Passengers',
        text: 'Do not carry extra passengers on a parcel job if it makes the load unsafe.',
      },
      {
        title: 'Accident Reporting Window',
        text: 'If you crash, use in-app incident report as soon as you can, and within 2 hours.',
      },
      {
        title: 'Quality Rating Threshold',
        text: 'Ratings: stay at or above 4.2 / 5.0. Below that, NodeLink may suspend you pending review.',
      },
      {
        title: 'Zero Harassment Policy',
        text: 'Abuse, threats, or sexual harassment of customers or node agents is an immediate ban.',
      },
    ],
  },
  {
    id: 'lost_or_damaged',
    title: '5. Lost, Stolen, or Damaged Parcels',
    icon: 'warning-outline',
    badge: 'Accountability',
    badgeColor: '#F59E0B',
    summary:
      'If a parcel is lost, stolen, or damaged while in your custody, report immediately.',
    bullets: [
      {
        title: 'Full Investigation',
        text: 'NodeLink investigates using GPS, photos, OTP logs, and both parties’ statements. A finding against you may mean a deduction from earnings up to the customer payout cap for that order, or a police report if theft is suspected.',
      },
      {
        title: 'No Side Cash Settlements',
        text: 'Do not settle privately in cash and hide the case from the app.',
      },
      {
        title: 'Theft & Absconding',
        text: 'If you abscond with a parcel, NodeLink may freeze the account, contact your guarantor, and report to the police.',
      },
    ],
  },
  {
    id: 'incidents_and_disputes',
    title: '6. Incidents & Disputes',
    icon: 'chatbubbles-outline',
    badge: 'Support Desk',
    badgeColor: '#6366F1',
    summary:
      'Timely resolution protocols ensure fairness between riders, senders, and receivers.',
    bullets: [
      {
        title: 'Accident or Damage Window',
        text: 'Report in the app within 2 hours.',
      },
      {
        title: 'Cooperation with Claims',
        text: 'Cooperate with customer claims. First platform decision target is 5 business days.',
      },
      {
        title: 'Packaging vs Handling',
        text: 'Packaging failure vs riding failure is decided objectively from pickup photos and your notes.',
      },
      {
        title: 'When Unsure',
        text: 'You are not asked to be a lawyer or a chemist. If unsure, refuse the parcel and call support.',
      },
    ],
  },
  {
    id: 'earnings_and_independence',
    title: '7. Earnings, Fees & Independence',
    icon: 'wallet-outline',
    badge: 'Financials',
    badgeColor: '#10B981',
    summary:
      'Job pay follows the live rider-earning rules in the app. You cover fuel, bike maintenance, and lawful vehicle insurance unless a written agreement says otherwise. NodeLink is not liable for your traffic fines or third-party injury beyond what Nigerian law requires of a platform.',
    bullets: [],
  },
  {
    id: 'account_action_matrix',
    title: '8. Account Action & Enforcement Matrix',
    icon: 'hammer-outline',
    badge: 'Enforcement',
    badgeColor: '#DC2626',
    summary:
      'NodeLink applies clear, progressive penalties to protect platform safety and customer trust.',
    matrix: [
      { issue: 'Missing or fake documents', action: 'Offline until fixed, or permanent ban if fraud.' },
      { issue: 'Refusing a lawful job too often without reason', action: 'Warning, then lower dispatch priority.' },
      { issue: 'Skipping OTP / no pickup photo', action: 'Warning, then account suspension.' },
      { issue: 'Prohibited item delivered anyway', action: 'Permanent ban and possible police report.' },
      { issue: 'Alcohol or drugs on a job', action: 'Immediate permanent ban.' },
      { issue: 'Absconding with parcel', action: 'Permanent ban, guarantor contact, and police report.' },
      { issue: 'Rating below 4.2', action: 'Suspension pending review or retraining.' },
    ],
  },
];

