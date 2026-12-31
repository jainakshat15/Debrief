import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Container, Link } from '@/components/ui';
import { CLOUD_AI_OFFERED } from '@/lib/ai/cloud';
import { CONTACT_EMAIL } from '@/lib/contact';

export const metadata: Metadata = {
  title: 'Privacy policy',
  description: 'What Debrief and the Debrief class recorder collect, why, and how to have it deleted.',
};

const UPDATED = '31 December 2026';

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-2.5 text-ink-2">
      <h2 className="text-h2 text-ink">{title}</h2>
      {children}
    </section>
  );
}

function Points({ children }: { children: ReactNode }) {
  return <ul className="grid list-disc gap-1.5 pl-5">{children}</ul>;
}

/** Public privacy policy for the website and the Chrome extension (Google and the Chrome Web Store link to it). */
export default function PrivacyPage() {
  return (
    <Container className="py-14 max-sm:py-8">
      <article className="mx-auto grid max-w-[70ch] gap-8">
        <header className="grid gap-2">
          <h1 className="text-h1">Privacy policy</h1>
          <p className="text-small text-ink-3">Last updated {UPDATED}</p>
          <p className="text-ink-2">
            Debrief helps teachers run online classes. This page explains what the Debrief website and the
            Debrief class recorder (our Chrome extension) collect, why, and what you can do about it. We don’t
            sell your data and we don’t show ads.
          </p>
        </header>

        <Part title="What we collect">
          <Points>
            <li>
              <strong className="text-ink">Your account:</strong> name, email, time zone and, for teachers,
              subjects. If you use a password we store only a scrambled (hashed) version. If you sign in with
              Google we get your name, email and profile picture.
            </li>
            <li>
              <strong className="text-ink">What you add:</strong> batches, student names and emails, classes,
              notes, files, quizzes, assignments, answers, marks, feedback and messages.
            </li>
            <li>
              <strong className="text-ink">Class recordings:</strong> the video, the names shown in the meeting,
              who spoke and when, and attendance worked out from that.
            </li>
            <li>
              <strong className="text-ink">Technical data:</strong> sign-in sessions with IP address and browser
              type, which features are used, and error logs. We use cookies only to keep you signed in and
              remember settings.
            </li>
          </Points>
        </Part>

        <Part title="The class recorder (Chrome extension)">
          <Points>
            <li>
              It records only after the teacher presses Start, and only the meeting tab and the teacher’s
              microphone. It stops when the class ends or the teacher presses Stop.
            </li>
            <li>
              While recording, it reads from the meeting page who is in the call, who is speaking and whether
              the teacher is muted. It works on Google Meet, Zoom, Microsoft Teams and Webex pages. The teacher’s voice is
              recorded only while they are unmuted in the meeting.
            </li>
            <li>
              On Google Meet it also switches on Meet’s own captions while recording and keeps them for a draft
              transcript. The draft and separate copies of the voices stay on the teacher’s computer and aren’t sent
              to us. They are deleted by themselves about two weeks after the class.
            </li>
            <li>
              The video is kept on the teacher’s computer until it is uploaded to the teacher’s own Google
              Drive. The names and speaking times are also sent to Debrief.
            </li>
            <li>It doesn’t collect your browsing history or read other websites, except Debrief itself to check who is signed in.</li>
          </Points>
        </Part>

        <Part title="The desktop app">
          <Points>
            <li>
              The app shows this website and keeps you signed in the same way. It can also turn your class recordings into
              text. That happens on your own computer: the audio isn’t sent to us or to a speech company.
            </li>
            <li>
              To do that it downloads the recording from your Google Drive (or from our storage, for files you uploaded),
              deletes that copy when it’s done, and saves the text to Debrief. You see the text; your students see it once
              you share the recording.
            </li>
            <li>
              It downloads speech and AI models from Hugging Face and new versions of itself from GitHub. They see your IP
              address, like any website you visit, but nothing about you or your classes.
            </li>
          </Points>
        </Part>

        <Part title="AI features">
          <Points>
            <li>
              AI features are off until the teacher sets up an AI. Then class text such as transcripts, notes, questions and
              students’ answers is used to write summaries, study material, quizzes, feedback and replies.
            </li>
            {CLOUD_AI_OFFERED && (
              <li>
                <strong className="text-ink">With the teacher’s own key:</strong> that text is sent to the AI company the
                teacher chose, under the teacher’s agreement with that company. Settings → AI says what each company may
                do with it. We store the key encrypted and delete it when the teacher removes it.
              </li>
            )}
            <li>
              <strong className="text-ink">On the teacher’s own computer:</strong> no AI company is involved. Debrief passes the
              questions to the teacher’s app and saves the answers. Copies made for this are deleted when the work is done,
              after 3 days at the latest.
            </li>
            <li>We don’t train AI models with your data.</li>
          </Points>
        </Part>

        <Part title="Google Drive and Google user data">
          <p>
            If a teacher connects Google Drive, we ask for access only to files Debrief creates and folders the
            teacher picks. We can’t see anything else in the Drive. We use it to save class recordings, play them
            back to the teacher and, once the teacher shares a recording, to their students. Access keys are stored
            encrypted. When a video plays, it passes through our server and isn’t stored there.
          </p>
          <p>
            Debrief’s use and transfer of information received from Google APIs follows the{' '}
            <Link href="https://developers.google.com/terms/api-services-user-data-policy">
              Google API Services User Data Policy
            </Link>
            , including the Limited Use requirements. We don’t use Google user data for ads or to train AI models, and
            people at Debrief don’t read it unless you ask us to, or it’s needed for security or by law.
          </p>
          <p>
            You can disconnect Drive in Recordings → Recorder settings, or remove Debrief in your{' '}
            <Link href="https://myaccount.google.com/permissions">Google account</Link>. Recordings already in
            your Drive stay there until you delete them.
          </p>
        </Part>

        <Part title="Who can see it">
          <Points>
            <li>Teachers see the students, work and messages in their own batches.</li>
            <li>Students see their own work and marks, and what their teacher shares with them.</li>
            <li>Admins of an institute see its teachers, students and settings.</li>
            <li>The few people who run Debrief, when they need to keep it working or to help you.</li>
            <li>
              Companies that run parts of Debrief for us, only to provide the service: website hosting, database,
              file storage and email delivery. They may process data outside your country.
            </li>
            <li>Authorities, when the law requires it.</li>
          </Points>
        </Part>

        <Part title="Recording students and children">
          <p>
            Teachers and institutes decide what to record. They must tell everyone in the class that it is being
            recorded and get any consent the law requires. For students under 18, that includes consent from a
            parent or guardian. If you are a parent and want something about your child corrected or deleted, contact the
            teacher or write to us.
          </p>
        </Part>

        <Part title="How long we keep it">
          <p>
            We keep your data while your account is active. Ask us to delete your account and we delete it and its
            data, except what the law makes us keep. Copies in backups go when those backups expire.
          </p>
        </Part>

        <Part title="Your choices">
          <p>
            You can ask for a copy of your data, a correction, or deletion, and you can withdraw consent. Write to{' '}
            <Link href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</Link> from the email you sign in with. This is
            also the address for questions and complaints.
          </p>
        </Part>

        <Part title="Changes">
          <p>
            If we change how we use your data, we update this page and tell you
            in Debrief or by email before it applies to you.
          </p>
        </Part>
      </article>
    </Container>
  );
}
