import NextLink from 'next/link';
import {
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  GraduationCap,
  Link2,
  ListTree,
  MessagesSquare,
  ToggleRight,
  Users,
} from 'lucide-react';
import { Badge, Button, Card, CardBody, Container } from '@/components/ui';
import { BySession, ButtonSkeleton } from './by-session';

const HIGHLIGHTS = [
  {
    icon: <CalendarDays />,
    title: 'Schedule and record',
    body: 'Schedule a class with a Meet, Zoom or Teams link. Record it from your browser and see who came and who spoke.',
  },
  {
    icon: <ListTree />,
    title: 'Plan the whole term',
    body: 'Map your syllabus, plan a chapter across dates, catch clashes and schedule every class at once.',
  },
  {
    icon: <BookOpen />,
    title: 'Notes, quizzes and practice',
    body: 'Keep notes, files and flashcards in one library, and build timed quizzes that mark themselves.',
  },
  {
    icon: <ClipboardCheck />,
    title: 'Assignments and grading',
    body: 'Share work with a batch, track who handed it in, and grade with feedback in one place.',
  },
  {
    icon: <MessagesSquare />,
    title: 'Messages in one place',
    body: 'Talk to one student or a whole batch. Nothing gets lost in chat groups.',
  },
  {
    icon: <Users />,
    title: 'See who is falling behind',
    body: 'Attendance, marks and weak topics for every student, with a clear list of who needs help.',
  },
];

const STEPS = [
  {
    n: 1,
    title: 'Pick your features',
    body: 'Start with the free starter pack and turn off anything you don’t need.',
  },
  {
    n: 2,
    title: 'Invite your batch',
    body: 'Share one link or code. Students join in a minute, on any phone.',
  },
  {
    n: 3,
    title: 'Teach as usual',
    body: 'Press one button to record. Share the recording, notes and work with your batch.',
  },
];

/** Public landing page. Static, so it loads at once; only the buttons wait until we know who is looking. */
export function Landing() {
  return (
    <>
      <section className="relative overflow-hidden border-b border-line">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-96 bg-[radial-gradient(60%_100%_at_50%_0%,var(--accent-soft),transparent)]"
        />
        <Container className="relative grid gap-6 py-20 text-center max-sm:py-12">
          <Badge tone="accent" className="mx-auto" icon={<GraduationCap />}>
            Everything around your online classes
          </Badge>
          <h1 className="mx-auto max-w-[18ch] font-display text-[3rem] leading-[1.05] font-bold tracking-[-0.03em] text-balance max-sm:text-[2.1rem]">
            Record every class. Help every student keep up.
          </h1>
          <p className="mx-auto max-w-[60ch] text-[1.1rem] text-ink-2 text-pretty">
            Debrief records your online classes to your own Google Drive, keeps notes, quizzes and work together,
            and shows you which students need help. Students get everything in one place.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <BySession
              fallback={
                <>
                  <ButtonSkeleton size="lg" className="w-44" />
                  <ButtonSkeleton size="lg" className="w-44" />
                </>
              }
              signedOut={
                <>
                  <Button asChild variant="primary" size="lg">
                    <NextLink href="/sign-up">Start as a teacher</NextLink>
                  </Button>
                  <Button asChild variant="secondary" size="lg" iconLeft={<Link2 />}>
                    <NextLink href="/sign-up?role=student">I have an invite</NextLink>
                  </Button>
                </>
              }
              signedIn={
                <Button asChild variant="primary" size="lg">
                  <NextLink href="/continue">Open Debrief</NextLink>
                </Button>
              }
            />
          </div>
          <p className="text-small text-ink-3">
            <BySession
              fallback={null}
              signedIn={null}
              signedOut={
                <>
                  Already using Debrief?{' '}
                  <NextLink
                    href="/sign-in"
                    className="font-semibold text-accent-ink underline-offset-2 hover:underline"
                  >
                    Sign in
                  </NextLink>
                  {' · '}
                </>
              }
            />
            <NextLink href="/download" className="font-semibold text-accent-ink underline-offset-2 hover:underline">
              Download the app
            </NextLink>
          </p>
        </Container>
      </section>

      <section id="features" aria-labelledby="features-title" className="py-16 max-sm:py-10">
        <Container className="grid gap-8">
          <div className="grid gap-2 text-center">
            <p className="eyebrow">What Debrief does</p>
            <h2 id="features-title" className="text-h1">
              Everything around the class, in one place
            </h2>
          </div>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {HIGHLIGHTS.map((h) => (
              <Card key={h.title}>
                <CardBody className="grid gap-2">
                  <span
                    aria-hidden
                    className="grid size-10 place-items-center rounded-md bg-accent-soft text-accent-ink [&_svg]:size-5"
                  >
                    {h.icon}
                  </span>
                  <h3 className="text-h3">{h.title}</h3>
                  <p className="text-small text-ink-2">{h.body}</p>
                </CardBody>
              </Card>
            ))}
          </div>
        </Container>
      </section>

      <section aria-labelledby="how-title" className="border-y border-line bg-surface py-16 max-sm:py-10">
        <Container className="grid gap-8">
          <div className="grid gap-2 text-center">
            <p className="eyebrow">How it works</p>
            <h2 id="how-title" className="text-h1">
              Set up in about five minutes
            </h2>
          </div>
          <ol className="grid gap-4 md:grid-cols-3">
            {STEPS.map((s) => (
              <li key={s.n} className="grid gap-2 rounded-md border border-line bg-bg p-5">
                <span
                  aria-hidden
                  className="grid size-8 place-items-center rounded-full bg-accent font-bold text-accent-contrast"
                >
                  {s.n}
                </span>
                <h3 className="text-h3">{s.title}</h3>
                <p className="text-small text-ink-2">{s.body}</p>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap justify-center gap-3">
            <Button asChild variant="secondary" iconLeft={<ToggleRight />}>
              <NextLink href="/features">See all features</NextLink>
            </Button>
          </div>
        </Container>
      </section>

      <section id="students" aria-labelledby="students-title" className="py-16 max-sm:py-10">
        <Container className="grid items-center gap-8 md:grid-cols-2">
          <div className="grid gap-3">
            <p className="eyebrow">For students</p>
            <h2 id="students-title" className="text-h1">
              Join your teacher’s batch with a link
            </h2>
            <p className="text-ink-2">
              Your teacher shares an invite link or a join code. Open it, create an account and you’ll see
              your classes, recordings, notes, quizzes and work in one place.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button asChild variant="primary" iconLeft={<GraduationCap />}>
                <NextLink href="/sign-up?role=student">Join with a code</NextLink>
              </Button>
              <BySession
                fallback={null}
                signedIn={null}
                signedOut={
                  <Button asChild variant="ghost">
                    <NextLink href="/sign-in">Sign in</NextLink>
                  </Button>
                }
              />
            </div>
          </div>
          <Card variant="soft">
            <CardBody className="grid gap-3">
              <p className="eyebrow">Join code</p>
              <p className="font-mono text-h1 tracking-[0.12em] tabular">ABCD-EFGH-JKMN</p>
              <p className="text-small text-ink-2">
                Type the code at <strong>Join a batch</strong>, or just open the link your teacher sent.
              </p>
            </CardBody>
          </Card>
        </Container>
      </section>
    </>
  );
}
