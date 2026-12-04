import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialProgressRecord,
  formatSourceLabel,
  getCompletionRequirementSummary,
  getSystemLessonApprovalUnmetRequirements,
  isQuizUnlocked,
  lessonVisibleToDriver,
  nextStatusAfterEvent,
  resolveEffectiveLessonStatus,
  shouldBumpSystemLessonVersion,
  SYSTEM_LESSON_STATUS_LABELS,
  SYSTEM_LESSON_STATUSES,
  type SystemLessonProgressRecord,
  type SystemLessonRecord,
} from './system-lessons';

function makeLesson(overrides: Partial<SystemLessonRecord> = {}): SystemLessonRecord {
  return {
    id: 'lesson-1',
    system_resource_id: 'sys-1',
    audience: 'Linehaul & P&D Drivers',
    device_requirements: 'iOS 16+ or Android 12+',
    estimated_minutes: 15,
    prerequisites: 'Active 52 Logistics driver profile',
    help_contact: 'office@52logisticsinc.com',
    privacy_notice: 'Use company-assigned credentials only.',
    written_steps_markdown: '1. Sign in.',
    visual_walkthrough_url: 'https://example.com/video',
    visual_transcript_markdown: 'Transcript text',
    troubleshooting_markdown: 'Contact dispatch if login fails.',
    before_operate_markdown: 'Complete inspection while parked.',
    parked_use_warning: 'Never use mobile devices while vehicle is in motion.',
    source_label: 'official_provider',
    source_title: 'Provider Guide',
    source_url: 'https://example.com/guide',
    source_publisher: 'Provider Inc.',
    source_checked_at: '2026-04-01',
    company_policy_overlay: 'Follow Terminal 170/176 dispatch rules.',
    owner_id: null,
    backup_owner_id: null,
    effective_date: '2026-04-01',
    change_summary: 'Initial release',
    completion_evidence: 'quiz',
    passing_score: 80,
    max_attempts: 3,
    due_days: 7,
    renewal_days: 365,
    is_restricted: false,
    terminal_ids: [],
    approval_state: 'approved',
    version_number: 1,
    ...overrides,
  };
}

function makeProgress(
  lesson: SystemLessonRecord,
  overrides: Partial<SystemLessonProgressRecord> = {}
): SystemLessonProgressRecord {
  return {
    ...createInitialProgressRecord('driver-1', lesson, new Date('2026-04-01T12:00:00Z')),
    ...overrides,
  };
}

test('system lesson statuses expose all 7 statuses and labels', () => {
  assert.equal(SYSTEM_LESSON_STATUSES.length, 7);
  assert.equal(SYSTEM_LESSON_STATUS_LABELS.awaiting_practical, 'Awaiting Practical Verification');
  assert.equal(formatSourceLabel('fedex_restricted'), 'FedEx/terminal-restricted instruction');
  assert.equal(formatSourceLabel('company_requirement'), '52 Logistics requirement');
});

test('opened event logs links_opened and moves not_started -> in_progress but never completes', () => {
  for (const evidence of [
    'quiz',
    'quiz_and_practical',
    'practical_only',
    'acknowledgement_and_practical',
    'vendor_evidence',
    'checklist_only',
  ] as const) {
    const lesson = makeLesson({ completion_evidence: evidence });
    const start = makeProgress(lesson);
    const res = nextStatusAfterEvent(lesson, start, {
      type: 'opened',
      linkSlug: 'motive-ios',
      now: '2026-04-02T10:00:00Z',
    });
    assert.equal(res.allowed, true);
    assert.equal(res.status, 'in_progress');
    assert.notEqual(res.status, 'complete');
    assert.deepEqual(res.nextProgress.links_opened, ['motive-ios']);
    assert.equal(res.nextProgress.completed_at, null);
  }
});

test('quiz types require BOTH content_reviewed and driver_confirmed_access before unlocking quiz', () => {
  const lesson = makeLesson({ completion_evidence: 'quiz' });
  let prog = makeProgress(lesson);

  assert.equal(isQuizUnlocked(lesson, prog).unlocked, false);
  const prematurePass = nextStatusAfterEvent(lesson, prog, 'quiz_passed');
  assert.equal(prematurePass.allowed, false);

  prog = nextStatusAfterEvent(lesson, prog, {
    type: 'content_reviewed',
    now: '2026-04-02T10:00:00Z',
  }).nextProgress;
  assert.equal(isQuizUnlocked(lesson, prog).unlocked, false);
  assert.equal(nextStatusAfterEvent(lesson, prog, 'quiz_passed').allowed, false);

  prog = nextStatusAfterEvent(lesson, prog, {
    type: 'driver_confirmed_access',
    now: '2026-04-02T10:05:00Z',
  }).nextProgress;
  assert.equal(isQuizUnlocked(lesson, prog).unlocked, true);

  const passRes = nextStatusAfterEvent(lesson, prog, {
    type: 'quiz_passed',
    now: '2026-04-02T10:10:00Z',
  });
  assert.equal(passRes.allowed, true);
  assert.equal(passRes.status, 'complete');
  assert.equal(passRes.nextProgress.completed_at, '2026-04-02T10:10:00.000Z');
  assert.equal(passRes.nextProgress.expires_at, '2027-04-02T10:10:00.000Z');
});

test('quiz_and_practical waits for management practical verification after quiz pass', () => {
  const lesson = makeLesson({ completion_evidence: 'quiz_and_practical', renewal_days: null });
  let prog = makeProgress(lesson);
  prog = nextStatusAfterEvent(lesson, prog, 'content_reviewed').nextProgress;
  prog = nextStatusAfterEvent(lesson, prog, 'driver_confirmed_access').nextProgress;

  // Reject practical before quiz pass
  const earlyVerify = nextStatusAfterEvent(lesson, prog, {
    type: 'practical_verified',
    verifiedBy: 'admin-1',
    notes: 'Too early',
  });
  assert.equal(earlyVerify.allowed, false);

  const passedQuiz = nextStatusAfterEvent(lesson, prog, {
    type: 'quiz_passed',
    now: '2026-04-03T12:00:00Z',
  });
  assert.equal(passedQuiz.status, 'awaiting_practical');
  assert.equal(passedQuiz.nextProgress.completed_at, null);

  // "Not yet" sets back to in_progress with note
  const rejected = nextStatusAfterEvent(lesson, passedQuiz.nextProgress, {
    type: 'practical_rejected',
    notes: 'Needs another DVIR walkthrough',
  });
  assert.equal(rejected.allowed, true);
  assert.equal(rejected.status, 'in_progress');
  assert.equal(rejected.nextProgress.practical_notes, 'Needs another DVIR walkthrough');

  // Re-advance to awaiting_practical on re-pass, then verify
  const repassed = nextStatusAfterEvent(lesson, rejected.nextProgress, 'quiz_passed').nextProgress;
  const verified = nextStatusAfterEvent(lesson, repassed, {
    type: 'practical_verified',
    verifiedBy: 'admin-1',
    notes: 'Completed supervised sample inspection',
    now: '2026-04-04T15:00:00Z',
  });
  assert.equal(verified.allowed, true);
  assert.equal(verified.status, 'complete');
  assert.equal(verified.nextProgress.practical_verified_by, 'admin-1');
  assert.equal(verified.nextProgress.completed_at, '2026-04-04T15:00:00.000Z');
  assert.equal(verified.nextProgress.expires_at, null);
});

test('practical_only and acknowledgement_and_practical move to awaiting_practical then complete on practical_verified', () => {
  const pLesson = makeLesson({ completion_evidence: 'practical_only' });
  let pProg = makeProgress(pLesson);
  pProg = nextStatusAfterEvent(pLesson, pProg, 'content_reviewed').nextProgress;
  const pWait = nextStatusAfterEvent(pLesson, pProg, 'driver_confirmed_access');
  assert.equal(pWait.status, 'awaiting_practical');
  const pDone = nextStatusAfterEvent(pLesson, pWait.nextProgress, {
    type: 'practical_verified',
    verifiedBy: 'mgr-1',
    notes: 'Verified in yard',
  });
  assert.equal(pDone.status, 'complete');

  const aLesson = makeLesson({ completion_evidence: 'acknowledgement_and_practical' });
  let aProg = makeProgress(aLesson);
  aProg = nextStatusAfterEvent(aLesson, aProg, 'content_reviewed').nextProgress;
  const blockedWithoutAck = nextStatusAfterEvent(aLesson, aProg, {
    type: 'driver_confirmed_access',
    acknowledged: false,
  });
  assert.equal(blockedWithoutAck.allowed, false);

  const aWait = nextStatusAfterEvent(aLesson, aProg, {
    type: 'driver_confirmed_access',
    acknowledged: true,
  });
  assert.equal(aWait.status, 'awaiting_practical');
  const aDone = nextStatusAfterEvent(aLesson, aWait.nextProgress, {
    type: 'practical_verified',
    verifiedBy: 'mgr-1',
    notes: 'Badge & gate exercise verified',
  });
  assert.equal(aDone.status, 'complete');
});

test('vendor_evidence waits in awaiting_practical until vendor_evidence_confirmed, checklist_only completes on review+confirm', () => {
  const vLesson = makeLesson({ completion_evidence: 'vendor_evidence' });
  let vProg = makeProgress(vLesson);
  vProg = nextStatusAfterEvent(vLesson, vProg, 'content_reviewed').nextProgress;
  vProg = nextStatusAfterEvent(vLesson, vProg, 'driver_confirmed_access').nextProgress;
  assert.equal(vProg.status, 'awaiting_practical');

  const vDone = nextStatusAfterEvent(vLesson, vProg, {
    type: 'vendor_evidence_confirmed',
    verifiedBy: 'admin-1',
    notes: 'FedEx certificate checked',
    now: '2026-04-05T09:00:00Z',
  });
  assert.equal(vDone.status, 'complete');
  assert.equal(vDone.nextProgress.vendor_evidence_confirmed_at, '2026-04-05T09:00:00.000Z');

  const cLesson = makeLesson({ completion_evidence: 'checklist_only', renewal_days: 180 });
  let cProg = makeProgress(cLesson);
  cProg = nextStatusAfterEvent(cLesson, cProg, 'content_reviewed').nextProgress;
  assert.equal(cProg.status, 'in_progress');
  const cDone = nextStatusAfterEvent(cLesson, cProg, {
    type: 'driver_confirmed_access',
    now: '2026-04-01T00:00:00Z',
  });
  assert.equal(cDone.status, 'complete');
  assert.ok(cDone.nextProgress.expires_at);
});

test('quiz failure allows retries up to max_attempts then stays failed until admin reset', () => {
  const lesson = makeLesson({ completion_evidence: 'quiz', max_attempts: 2 });
  let prog = makeProgress(lesson);
  prog = nextStatusAfterEvent(lesson, prog, 'content_reviewed').nextProgress;
  prog = nextStatusAfterEvent(lesson, prog, 'driver_confirmed_access').nextProgress;

  const fail1 = nextStatusAfterEvent(lesson, prog, 'quiz_failed');
  assert.equal(fail1.allowed, true);
  assert.equal(fail1.status, 'failed');
  assert.equal(fail1.nextProgress.quiz_attempts_used, 1);
  assert.equal(isQuizUnlocked(lesson, fail1.nextProgress).unlocked, true);

  const fail2 = nextStatusAfterEvent(lesson, fail1.nextProgress, 'quiz_failed');
  assert.equal(fail2.allowed, true);
  assert.equal(fail2.status, 'failed');
  assert.equal(fail2.nextProgress.quiz_attempts_used, 2);
  assert.equal(isQuizUnlocked(lesson, fail2.nextProgress).unlocked, false);

  // Attempt 3 rejected while max_attempts exhausted
  const attempt3 = nextStatusAfterEvent(lesson, fail2.nextProgress, 'quiz_passed');
  assert.equal(attempt3.allowed, false);
  assert.equal(attempt3.status, 'failed');

  // Admin reset clears attempts and restores not_started with reset_reason
  const reset = nextStatusAfterEvent(lesson, fail2.nextProgress, {
    type: 'reset',
    resetReason: 'Reviewed missed inspection questions with safety lead',
  });
  assert.equal(reset.allowed, true);
  assert.equal(reset.status, 'not_started');
  assert.equal(reset.nextProgress.quiz_attempts_used, 0);
  assert.equal(
    reset.nextProgress.reset_reason,
    'Reviewed missed inspection questions with safety lead'
  );
});

test('expire transitions complete lessons past expires_at to expired', () => {
  const lesson = makeLesson({ completion_evidence: 'quiz', renewal_days: 30 });
  let prog = makeProgress(lesson);
  prog = nextStatusAfterEvent(lesson, prog, 'content_reviewed').nextProgress;
  prog = nextStatusAfterEvent(lesson, prog, 'driver_confirmed_access').nextProgress;
  prog = nextStatusAfterEvent(lesson, prog, {
    type: 'quiz_passed',
    now: '2026-01-01T00:00:00Z',
  }).nextProgress;
  assert.equal(prog.status, 'complete');

  const tooEarly = nextStatusAfterEvent(lesson, prog, {
    type: 'expire',
    now: '2026-01-15T00:00:00Z',
  });
  assert.equal(tooEarly.allowed, false);
  assert.equal(tooEarly.status, 'complete');

  const expired = nextStatusAfterEvent(lesson, prog, {
    type: 'expire',
    now: '2026-02-05T00:00:00Z',
  });
  assert.equal(expired.allowed, true);
  assert.equal(expired.status, 'expired');
  assert.match(getCompletionRequirementSummary(lesson, expired.nextProgress, true), /Expired/);
});

test('lessonVisibleToDriver enforces approval_state, terminal_ids, restricted owner_approved, and active driver', () => {
  const baseLesson = makeLesson({ approval_state: 'approved', terminal_ids: ['t-170'], is_restricted: false });
  const driver170 = { id: 'd-1', terminal_id: 't-170', disabled_at: null, account_status: 'active' };
  const driver176 = { id: 'd-2', terminal_id: 't-176', disabled_at: null, account_status: 'active' };
  const sysApproved = { is_restricted: false, owner_approved: true, terminal_ids: ['t-170'] };

  assert.equal(lessonVisibleToDriver(baseLesson, driver170, sysApproved), true);
  // Unapproved lesson hidden from driver
  assert.equal(
    lessonVisibleToDriver({ ...baseLesson, approval_state: 'draft' }, driver170, sysApproved),
    false
  );
  // Other terminal hidden
  assert.equal(lessonVisibleToDriver(baseLesson, driver176, sysApproved), false);
  // Restricted lesson without owner_approved hidden
  assert.equal(
    lessonVisibleToDriver(
      { ...baseLesson, is_restricted: true },
      driver170,
      { is_restricted: true, owner_approved: false, terminal_ids: ['t-170'] }
    ),
    false
  );
  // Restricted lesson with owner_approved visible to active driver
  assert.equal(
    lessonVisibleToDriver(
      { ...baseLesson, is_restricted: true },
      driver170,
      { is_restricted: true, owner_approved: true, terminal_ids: ['t-170'] }
    ),
    true
  );
  // Disabled driver hidden
  assert.equal(
    lessonVisibleToDriver(
      { ...baseLesson, is_restricted: true },
      { ...driver170, disabled_at: '2026-04-01T00:00:00Z' },
      { is_restricted: true, owner_approved: true, terminal_ids: ['t-170'] }
    ),
    false
  );

  // Access-restricted release statuses hide restricted lessons, keep normal lessons visible
  for (const status of ['restricted', 'suspended', 'pending_investigation'] as const) {
    assert.equal(
      lessonVisibleToDriver(
        { ...baseLesson, is_restricted: true },
        { ...driver170, release_status: status },
        { is_restricted: true, owner_approved: true, terminal_ids: ['t-170'] }
      ),
      false
    );
    assert.equal(
      lessonVisibleToDriver(
        baseLesson,
        { ...driver170, release_status: status },
        { is_restricted: true, owner_approved: true, terminal_ids: ['t-170'] }
      ),
      false
    );
    assert.equal(
      lessonVisibleToDriver(
        baseLesson,
        { ...driver170, release_status: status },
        sysApproved
      ),
      true
    );
  }

  // released and not_released (including missing) drivers keep restricted lessons when owner_approved
  for (const status of ['released', 'not_released', null, undefined] as const) {
    assert.equal(
      lessonVisibleToDriver(
        { ...baseLesson, is_restricted: true },
        { ...driver170, release_status: status },
        { is_restricted: true, owner_approved: true, terminal_ids: ['t-170'] }
      ),
      true
    );
  }
});

test('getSystemLessonApprovalUnmetRequirements checks owner, backup owner, source, effective date, content pending, and quiz', () => {
  const completeLesson = {
    owner_id: '11110001-1111-4111-8111-111111111111',
    backup_owner_id: '11110002-1111-4111-8111-111111111111',
    source_url: 'https://gomotive.com/guide',
    source_title: 'Motive Driver Guide',
    effective_date: '2026-04-01',
    written_steps_markdown: '1. Launch app while parked.\n2. Verify vehicle.',
    completion_evidence: 'quiz' as const,
  };
  const validQuiz = [
    { id: 'q1', prompt: 'Parked only?', options: ['Yes', 'No'], correctIndex: 0 },
  ];

  assert.deepEqual(getSystemLessonApprovalUnmetRequirements(completeLesson, validQuiz), []);

  const missingAll = getSystemLessonApprovalUnmetRequirements(
    {
      owner_id: null,
      backup_owner_id: null,
      source_url: null,
      source_title: '',
      effective_date: null,
      written_steps_markdown: 'Content pending owner review.',
      completion_evidence: 'quiz' as const,
    },
    []
  );
  assert.equal(missingAll.length, 6);
  assert.ok(missingAll.some((m) => m.includes('owner must be assigned')));
  assert.ok(missingAll.some((m) => m.includes('backup owner must be assigned')));
  assert.ok(missingAll.some((m) => m.includes('source URL or source title')));
  assert.ok(missingAll.some((m) => m.includes('effective date is required')));
  assert.ok(missingAll.some((m) => m.includes('Content pending')));
  assert.ok(missingAll.some((m) => m.includes('At least one quiz question')));
});

test('shouldBumpSystemLessonVersion returns true only when approved lesson changes written steps, troubleshooting, or quiz', () => {
  const existingApproved = {
    approval_state: 'approved',
    version_number: 1,
    written_steps_markdown: 'Step 1: Check in.',
    troubleshooting_markdown: 'Contact dispatch.',
  };
  const existingDraft = {
    approval_state: 'draft',
    version_number: 1,
    written_steps_markdown: 'Step 1: Check in.',
    troubleshooting_markdown: 'Contact dispatch.',
  };
  const qA = [{ id: 'q1', prompt: 'Q1', options: ['A', 'B'], correctIndex: 0 }];
  const qB = [{ id: 'q1', prompt: 'Q1 modified', options: ['A', 'B'], correctIndex: 0 }];

  // Draft edits never bump version
  assert.equal(
    shouldBumpSystemLessonVersion({
      existingLesson: existingDraft,
      incomingWrittenSteps: 'Step 1: Modified.',
      incomingTroubleshooting: 'Contact dispatch.',
      existingQuizQuestions: qA,
      incomingQuizQuestions: qA,
    }),
    false
  );

  // Approved with identical content does not bump
  assert.equal(
    shouldBumpSystemLessonVersion({
      existingLesson: existingApproved,
      incomingWrittenSteps: 'Step 1: Check in.',
      incomingTroubleshooting: 'Contact dispatch.',
      existingQuizQuestions: qA,
      incomingQuizQuestions: qA,
    }),
    false
  );

  // Steps changed -> bump
  assert.equal(
    shouldBumpSystemLessonVersion({
      existingLesson: existingApproved,
      incomingWrittenSteps: 'Step 1: Check in at guard shack.',
      incomingTroubleshooting: 'Contact dispatch.',
      existingQuizQuestions: qA,
      incomingQuizQuestions: qA,
    }),
    true
  );

  // Troubleshooting changed -> bump
  assert.equal(
    shouldBumpSystemLessonVersion({
      existingLesson: existingApproved,
      incomingWrittenSteps: 'Step 1: Check in.',
      incomingTroubleshooting: 'Call terminal safety office.',
      existingQuizQuestions: qA,
      incomingQuizQuestions: qA,
    }),
    true
  );

  // Quiz questions changed -> bump
  assert.equal(
    shouldBumpSystemLessonVersion({
      existingLesson: existingApproved,
      incomingWrittenSteps: 'Step 1: Check in.',
      incomingTroubleshooting: 'Contact dispatch.',
      existingQuizQuestions: qA,
      incomingQuizQuestions: qB,
    }),
    true
  );
});

test('resolveEffectiveLessonStatus detects past expires_at and returns expired', () => {
  assert.equal(resolveEffectiveLessonStatus(null), 'not_started');

  const activeComplete = {
    status: 'complete' as const,
    expires_at: '2026-12-31T00:00:00Z',
  };
  assert.equal(
    resolveEffectiveLessonStatus(activeComplete, new Date('2026-06-01T00:00:00Z')),
    'complete'
  );

  const expiredComplete = {
    status: 'complete' as const,
    expires_at: '2026-05-01T00:00:00Z',
  };
  assert.equal(
    resolveEffectiveLessonStatus(expiredComplete, new Date('2026-06-01T00:00:00Z')),
    'expired'
  );

  const inProgress = {
    status: 'in_progress' as const,
    expires_at: null,
  };
  assert.equal(resolveEffectiveLessonStatus(inProgress), 'in_progress');
});
