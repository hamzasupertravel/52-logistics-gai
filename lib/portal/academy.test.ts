import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canDownloadHandbook,
  canDriverCertifyModule,
  evaluateModule3Completion,
  evaluateModuleEligibility,
  gradeQuizSubmission,
  parseMarkdownBlocks,
  PROFILE_UPDATE_SCHEMA,
  sanitizeQuizForDriver,
  SIGNATURE_INPUT_SCHEMA,
} from './academy';

const SAMPLE_QUIZ = [
  {
    id: 'q1',
    prompt: 'Which system is used for ELD and Hours of Service logs?',
    options: ['Trip Buddy', 'Motive Driver', 'Whip Around', 'Personal Calendar'],
    correctIndex: 1,
    explanation: 'Motive Driver is the approved ELD/HOS application.',
  },
  {
    id: 'q2',
    prompt: 'When must pre-trip DVIR inspections be completed?',
    options: ['Before operating the unit', 'At the end of the week', 'Only after a roadside stop'],
    correctIndex: 0,
    explanation: 'Every shift requires pre-trip and post-trip DVIR via Whip Around.',
  },
];

test('sanitizeQuizForDriver removes all answer keys and explanations before reaching browser', () => {
  const driverView = sanitizeQuizForDriver(SAMPLE_QUIZ);
  assert.equal(driverView.length, 2);
  assert.deepEqual(Object.keys(driverView[0]).sort(), ['id', 'options', 'prompt']);
  assert.equal('correctIndex' in driverView[0], false);
  assert.equal('explanation' in driverView[0], false);
});

test('gradeQuizSubmission computes server-side score and enforces passing threshold & max attempts', () => {
  const passResult = gradeQuizSubmission({
    rawQuestions: SAMPLE_QUIZ,
    submittedAnswers: { q1: 1, q2: 0 },
    passingScore: 80,
    previousAttempts: 0,
    maxAttempts: 3,
  });
  assert.equal(passResult.allowed, true);
  assert.equal(passResult.score, 100);
  assert.equal(passResult.passed, true);
  assert.equal(passResult.attemptNumber, 1);

  const failResult = gradeQuizSubmission({
    rawQuestions: SAMPLE_QUIZ,
    submittedAnswers: { q1: 0, q2: 0 },
    passingScore: 80,
    previousAttempts: 1,
    maxAttempts: 3,
  });
  assert.equal(failResult.allowed, true);
  assert.equal(failResult.score, 50);
  assert.equal(failResult.passed, false);
  assert.equal(failResult.attemptNumber, 2);

  const lockedResult = gradeQuizSubmission({
    rawQuestions: SAMPLE_QUIZ,
    submittedAnswers: { q1: 1, q2: 0 },
    passingScore: 80,
    previousAttempts: 3,
    maxAttempts: 3,
  });
  assert.equal(lockedResult.allowed, false);
});

test('evaluateModuleEligibility locks draft/unapproved modules and incomplete prerequisites', () => {
  const draftLock = evaluateModuleEligibility({
    moduleApprovalState: 'draft',
    currentVersionId: null,
    versionApprovalState: null,
    prerequisiteModuleId: null,
    isDriverAccount: true,
  });
  assert.equal(draftLock.completable, false);
  assert.equal(draftLock.lockReason, 'pending_owner_approval');

  const prereqLock = evaluateModuleEligibility({
    moduleApprovalState: 'approved',
    currentVersionId: 'ver-1',
    versionApprovalState: 'approved',
    prerequisiteModuleId: 'mod-1',
    prerequisiteTitle: '1. Welcome to 52 Logistics',
    prerequisiteStatus: 'in_progress',
    isDriverAccount: true,
  });
  assert.equal(prereqLock.completable, false);
  assert.equal(prereqLock.lockReason, 'prerequisite_incomplete');

  const unlocked = evaluateModuleEligibility({
    moduleApprovalState: 'approved',
    currentVersionId: 'ver-1',
    versionApprovalState: 'approved',
    prerequisiteModuleId: 'mod-1',
    prerequisiteStatus: 'completed',
    isDriverAccount: true,
  });
  assert.equal(unlocked.completable, true);
  assert.equal(unlocked.lockReason, null);
});

test('opening external system links never allows module certification without review & passed quiz', () => {
  const eligibility = evaluateModuleEligibility({
    moduleApprovalState: 'approved',
    currentVersionId: 'ver-3',
    versionApprovalState: 'approved',
    prerequisiteModuleId: null,
    isDriverAccount: true,
  });

  const linksOnly = canDriverCertifyModule({
    eligibility,
    contentReviewedAt: null,
    hasQuiz: true,
    quizPassedAt: null,
    linksOpened: ['motive-driver', 'whip-around'],
  });
  assert.equal(linksOnly.allowed, false);

  const reviewedWithoutQuiz = canDriverCertifyModule({
    eligibility,
    contentReviewedAt: '2026-11-25T10:00:00Z',
    hasQuiz: true,
    quizPassedAt: null,
    linksOpened: ['motive-driver'],
  });
  assert.equal(reviewedWithoutQuiz.allowed, false);

  const valid = canDriverCertifyModule({
    eligibility,
    contentReviewedAt: '2026-11-25T10:00:00Z',
    hasQuiz: true,
    quizPassedAt: '2026-11-25T10:05:00Z',
    linksOpened: ['motive-driver'],
  });
  assert.equal(valid.allowed, true);
});

test('handbook download enforces approved state and signed acknowledgement', () => {
  assert.equal(
    canDownloadHandbook({ approvalState: 'draft', hasSignedAcknowledgement: false }).allowed,
    false
  );
  assert.equal(
    canDownloadHandbook({ approvalState: 'approved', hasSignedAcknowledgement: false }).allowed,
    false
  );
  assert.equal(
    canDownloadHandbook({ approvalState: 'approved', hasSignedAcknowledgement: true }).allowed,
    true
  );
});

test('profile & signature schemas reject privilege fields and unconfirmed statements', () => {
  const badProfile = PROFILE_UPDATE_SCHEMA.safeParse({
    fullName: 'Driver One',
    preferredName: '',
    phone: '717-555-0199',
    emergencyContact: { name: 'Jane One', relationship: 'Spouse', phone: '717-555-0188' },
    role: 'admin',
  });
  assert.equal(badProfile.success, false);

  const badSignature = SIGNATURE_INPUT_SCHEMA.safeParse({
    signatureName: 'Driver One',
    confirmedStatement: false,
    signatureData: 'javascript:alert(1)',
  });
  assert.equal(badSignature.success, false);
});

test('parseMarkdownBlocks converts headings and lists cleanly without HTML injection', () => {
  const blocks = parseMarkdownBlocks('## Expectations\n\nFollow DOT HOS rules.\n\n- Check Motive\n- Complete DVIR');
  assert.equal(blocks.length, 3);
  assert.equal(blocks[0].type, 'h2');
  assert.equal(blocks[1].type, 'p');
  assert.equal(blocks[2].type, 'ul');
});

test('evaluateModule3Completion evaluates empty, partial, all-complete, and expired states', () => {
  const empty = evaluateModule3Completion([]);
  assert.equal(empty.totalAssigned, 0);
  assert.equal(empty.allComplete, false);
  assert.equal(empty.hasExpired, false);
  assert.equal(empty.statusLabel, 'No Systems Assigned');

  const partial = evaluateModule3Completion([
    { status: 'complete' },
    { status: 'in_progress' },
    { status: 'not_started' },
  ]);
  assert.equal(partial.totalAssigned, 3);
  assert.equal(partial.completedCount, 1);
  assert.equal(partial.allComplete, false);
  assert.equal(partial.hasExpired, false);
  assert.equal(partial.statusLabel, 'In Progress');

  const allComplete = evaluateModule3Completion([
    { status: 'complete' },
    { status: 'complete' },
  ]);
  assert.equal(allComplete.totalAssigned, 2);
  assert.equal(allComplete.completedCount, 2);
  assert.equal(allComplete.allComplete, true);
  assert.equal(allComplete.hasExpired, false);
  assert.equal(allComplete.statusLabel, 'Complete');

  const withExpired = evaluateModule3Completion([
    { status: 'complete' },
    { status: 'expired' },
  ]);
  assert.equal(withExpired.totalAssigned, 2);
  assert.equal(withExpired.completedCount, 1);
  assert.equal(withExpired.expiredCount, 1);
  assert.equal(withExpired.allComplete, false);
  assert.equal(withExpired.hasExpired, true);
  assert.equal(withExpired.statusLabel, 'Renewal needed');
});

test('canDriverCertifyModule enforces Module 3 derived completion rules', () => {
  const eligibility = evaluateModuleEligibility({
    moduleApprovalState: 'approved',
    currentVersionId: 'ver-3',
    versionApprovalState: 'approved',
    prerequisiteModuleId: null,
    isDriverAccount: true,
  });

  // Empty assignments fails
  const emptyRes = canDriverCertifyModule({
    eligibility,
    contentReviewedAt: '2026-04-01T10:00:00Z',
    hasQuiz: false,
    quizPassedAt: null,
    moduleNumber: 3,
    module3Evaluation: evaluateModule3Completion([]),
  });
  assert.equal(emptyRes.allowed, false);

  // Incomplete lessons fails
  const incompleteRes = canDriverCertifyModule({
    eligibility,
    contentReviewedAt: '2026-04-01T10:00:00Z',
    hasQuiz: false,
    quizPassedAt: null,
    moduleNumber: 3,
    module3Evaluation: evaluateModule3Completion([{ status: 'complete' }, { status: 'in_progress' }]),
  });
  assert.equal(incompleteRes.allowed, false);
  assert.ok(incompleteRes.reason?.includes('every approved, assigned system orientation lesson is complete'));

  // Expired lesson fails with Renewal needed
  const expiredRes = canDriverCertifyModule({
    eligibility,
    contentReviewedAt: '2026-04-01T10:00:00Z',
    hasQuiz: false,
    quizPassedAt: null,
    moduleNumber: 3,
    module3Evaluation: evaluateModule3Completion([{ status: 'complete' }, { status: 'expired' }]),
  });
  assert.equal(expiredRes.allowed, false);
  assert.ok(expiredRes.reason?.includes('Renewal needed'));

  // All complete succeeds
  const allCompleteRes = canDriverCertifyModule({
    eligibility,
    contentReviewedAt: '2026-04-01T10:00:00Z',
    hasQuiz: false,
    quizPassedAt: null,
    moduleNumber: 3,
    module3Evaluation: evaluateModule3Completion([{ status: 'complete' }, { status: 'complete' }]),
  });
  assert.equal(allCompleteRes.allowed, true);
});
