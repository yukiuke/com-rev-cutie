import Link from "next/link";

export const FAQ_SECTIONS = [
  { id: "getting-started", title: "Getting started" },
  { id: "reading-cards", title: "Reading a project card" },
  { id: "searching", title: "Searching" },
  { id: "accounts", title: "Accounts and trust" },
  { id: "reviewing", title: "Reviewing" },
  { id: "submitting", title: "Submitting and reporting" },
] as const;

type SectionId = (typeof FAQ_SECTIONS)[number]["id"];

interface FaqEntry {
  id: string;
  section: SectionId;
  question: string;
  answer: React.ReactNode;
}

const Ref = ({ to, children }: { to: string; children: React.ReactNode }) => (
  <a href={`#${to}`} className="font-semibold underline underline-offset-2">
    {children}
  </a>
);

export const FAQ = [
  {
    id: "what-is-this",
    section: "getting-started",
    question: "What is this site?",
    answer: (
      <>
        <p>
          A review site for fighting game decomps, recomps, ports, mods, and plugins. Anyone can post a build and call
          it the definitive version. Here, the community rates each release on performance, originality,
          completeness, and setup ease.
        </p>
        <p>
          Opinions are weighted by how much we can trust the account behind them.
          The <Link href="/about" className="font-semibold underline underline-offset-2">About page</Link> explains why.
        </p>
      </>
    ),
  },
  {
    id: "download",
    section: "getting-started",
    question: "Where do I download a project?",
    answer: (
      <p>
        Not here. We never host binaries. Open a project and use the repository link under its summary, which always
        points to GitHub, GitLab, or Codeberg. Compare the SHA-256 hash in the Release tile with the file you
        download.
      </p>
    ),
  },
  {
    id: "project-types",
    section: "getting-started",
    question: "What's the difference between a decomp, recomp, port, mod, and plugin?",
    answer: (
      <ul className="list-disc space-y-1 pl-5">
        <li>
          <strong>Decomp:</strong> the original game rebuilt as readable source code that compiles back into a
          matching game.
        </li>
        <li>
          <strong>Recomp:</strong> the original machine code translated straight into a native program for modern
          hardware.
        </li>
        <li>
          <strong>Port:</strong> the game made to run on a platform it never shipped on.
        </li>
        <li>
          <strong>Mod:</strong> changes to the game itself, such as balance patches, netcode, or new content.
        </li>
        <li>
          <strong>Plugin:</strong> an add-on for an emulator or a launcher, such as a renderer or input layer.
        </li>
      </ul>
    ),
  },
  {
    id: "card-details",
    section: "reading-cards",
    question: "Where are the detailed scores on a card?",
    answer: (
      <p>
        Hover over a card, or move to it with the Tab key, to reveal the 30-day signal trend, the four score bars,
        the per-OS ratings, and the most common tags. On a phone or tablet, tap the card to open the project page,
        which shows everything.
      </p>
    ),
  },
  {
    id: "signal",
    section: "reading-cards",
    question: "What is the number in the bottom-right corner of a card?",
    answer: (
      <>
        <p>
          That&apos;s the <strong>Signal</strong>, a 0 to 100 score that results are sorted by. It blends the
          weighted ratings: performance counts 35%, originality 30%, completeness 25%, and setup ease 10%.
        </p>
        <p>
          Two penalties can pull it down. A low <Ref to="security-shield">Security Trust Index</Ref> multiplies it by
          0.5 or 0.1, and an originality rating below 2.5 multiplies it by 0.65, so low-effort clones rank below the
          projects they copied. When a penalty applies, the hover view shows how many points it cost.
        </p>
      </>
    ),
  },
  {
    id: "sentiment",
    section: "reading-cards",
    question: "What do the sentiment badges mean?",
    answer: (
      <>
        <p>They&apos;re a plain-language label for the Signal:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Overwhelmingly Positive: 85 and above</li>
          <li>Very Positive: 72 to 84</li>
          <li>Positive: 60 to 71</li>
          <li>Mixed: 45 to 59</li>
          <li>Negative: 30 to 44</li>
          <li>Overwhelmingly Negative: below 30</li>
          <li>Unrated: no reviews yet</li>
        </ul>
      </>
    ),
  },
  {
    id: "security-shield",
    section: "reading-cards",
    question: "What does the shield number mean?",
    answer: (
      <>
        <p>
          It&apos;s the <strong>Security Trust Index</strong>, from 0 to 100. 60 and above reads as Trusted, 30 to
          59 as Caution, and below 30 as Unsafe.
        </p>
        <p>
          Every project starts at 40. It gains 20 for open source, 10 for automated CI builds, 5 for not shipping
          game assets, and 25 if VirusTotal finds nothing in the latest release. Many VirusTotal detections, or a
          verified malware report on any release, take points away. A verified report keeps counting until a
          moderator marks it resolved, or until a newer release scans clean on VirusTotal.
        </p>
      </>
    ),
  },
  {
    id: "fork-ai-tags",
    section: "reading-cards",
    question: "What do the Fork and AI-Assisted pills mean?",
    answer: (
      <p>
        <strong>Fork</strong> means the project is derived from another project indexed here. The project page shows
        the full family tree. <strong>AI-Assisted</strong> means the project discloses, or the community has
        confirmed, that AI tools did a significant part of the work. Neither is a penalty on its own.
      </p>
    ),
  },
  {
    id: "my-os",
    section: "reading-cards",
    question: "Why does a card show a rating for my operating system?",
    answer: (
      <p>
        Your browser reports which operating system you&apos;re on, and we show that platform&apos;s average first. A
        build that runs perfectly on Windows can be miserable on a Steam Deck. Nothing about your system is stored.
      </p>
    ),
  },
  {
    id: "search",
    section: "searching",
    question: "How do I search and filter?",
    answer: (
      <>
        <p>
          Click the search bar on the homepage, or press <kbd className="font-mono">Ctrl K</kbd> (
          <kbd className="font-mono">⌘ K</kbd> on a Mac) from anywhere on the homepage. Search matches project and game
          names and tolerates typos.
        </p>
        <p>
          The filters stay hidden until the search bar has focus. Then a drawer opens with project type and OS
          filters. You can also click a colored segment of the &ldquo;Indexed projects&rdquo; bar to filter to that
          type. Press Escape to close the drawer.
        </p>
      </>
    ),
  },
  {
    id: "hide-forks",
    section: "searching",
    question: "What does \u201cHide Low-Originality Forks\u201d do?",
    answer: (
      <p>
        It removes every project whose weighted originality is below 2.5, which usually means a reupload or wrapper
        that adds little to the project it copied. Despite the name, it applies to any project with low originality,
        not only ones marked as forks.
      </p>
    ),
  },
  {
    id: "sign-in-choice",
    section: "accounts",
    question: "Which sign-in should I use?",
    answer: (
      <>
        <p>The one with the most history behind it. Your sign-in method sets your starting trust tier:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>GitHub or GitLab</strong> with at least one public repository: Developer tier.
          </li>
          <li>
            <strong>Discord, Steam</strong>, or GitHub or GitLab without public repositories: Community tier.
          </li>
          <li>
            <strong>Email link:</strong> Unverified tier. You can write reviews, but they carry less weight.
          </li>
        </ul>
        <p>
          You can link more providers later, and your tier only ever goes up. See{" "}
          <Ref to="trust-tiers">trust tiers</Ref>.
        </p>
      </>
    ),
  },
  {
    id: "trust-tiers",
    section: "accounts",
    question: "What do Unverified, Community, Developer, and Maintainer mean?",
    answer: (
      <>
        <p>They&apos;re trust tiers, shown in the pill next to your username. Each tier includes everything below it.</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Unverified</strong> (email only): write reviews, weighted 0.4x.
          </li>
          <li>
            <strong>Community</strong>: reviews weighted 1.0x. Can also file security reports.
          </li>
          <li>
            <strong>Developer</strong>: reviews weighted 1.6x, and 2.0x for originality and security. Can also link
            forks to their parent projects.
          </li>
          <li>
            <strong>Maintainer</strong>: the verified owner of at least one project here. Can also publish releases
            for their own projects. Their reviews of their own projects count zero.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "account-settings",
    section: "accounts",
    question: "Where are my account settings?",
    answer: (
      <p>
        Click your <strong>@username</strong> at the top right to open Linked accounts. There you can connect or
        disconnect GitHub, GitLab, Discord, Steam, or email. You can&apos;t disconnect your last way to sign in, or the
        GitHub or GitLab account that proves you maintain a project.
      </p>
    ),
  },
  {
    id: "review-weight",
    section: "accounts",
    question: "Why does my review count less than someone else's?",
    answer: (
      <>
        <p>Every review is weighted, and several things change the weight:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Your tier.</strong> See <Ref to="trust-tiers">trust tiers</Ref>.
          </li>
          <li>
            <strong>Account age.</strong> A brand-new account counts half. It reaches full weight after 180 days. Age
            comes from the first GitHub, GitLab, Discord, or Steam account you signed in with, so an established
            account counts fully from day one here.
          </li>
          <li>
            <strong>Release age.</strong> Each newer release of the project shrinks a review&apos;s weight by about
            30%, because bugs get fixed and the review stops describing what people download.
          </li>
        </ul>
        <p>
          Scores also start at a neutral 3.2 and only move as weighted reviews accumulate, so one review can&apos;t
          swing a project on its own.
        </p>
      </>
    ),
  },
  {
    id: "write-review",
    section: "reviewing",
    question: "How do I write a review?",
    answer: (
      <ol className="list-decimal space-y-1 pl-5">
        <li>Sign in.</li>
        <li>Open the project by clicking its card.</li>
        <li>
          Scroll to the bottom, past the reviews, to <strong>Write a review</strong>.
        </li>
        <li>
          Pick the version you actually ran. Your OS and CPU are filled in automatically, so check that they&apos;re
          right.
        </li>
        <li>Rate the four scores, add up to three tags, and optionally describe your hardware and experience.</li>
      </ol>
    ),
  },
  {
    id: "rating-axes",
    section: "reviewing",
    question: "What do Performance, Originality, Completeness, and Setup ease mean?",
    answer: (
      <ul className="list-disc space-y-1 pl-5">
        <li>
          <strong>Performance:</strong> frame rate, input delay, glitches, and how faithful it is to the original
          hardware.
        </li>
        <li>
          <strong>Originality:</strong> does it add real value, or is it a needless duplicate of something that
          already exists?
        </li>
        <li>
          <strong>Completeness:</strong> how much of the game works: modes, characters, netplay, menus.
        </li>
        <li>
          <strong>Setup ease:</strong> how hard it is to get running, including providing your own game files.
        </li>
      </ul>
    ),
  },
  {
    id: "one-review",
    section: "reviewing",
    question: "Can I edit my review or post another one?",
    answer: (
      <p>
        You get one review per release. You can edit that review, or withdraw it. A withdrawn review cannot be
        replaced on that release. When a new version comes out, you can review that version too. Your older review
        keeps counting, at a reduced weight.
      </p>
    ),
  },
  {
    id: "score-delay",
    section: "reviewing",
    question: "I posted a review. Why didn't the score change?",
    answer: (
      <p>
        Your review appears on the project&apos;s review wall right away, but scores are recalculated in the background.
        Reload the page after a few seconds.
      </p>
    ),
  },
  {
    id: "maintainer-notes",
    section: "reviewing",
    question: "Why are maintainer notes shown but not counted?",
    answer: (
      <p>
        Nobody gets to grade their own homework. A project&apos;s maintainer can post setup notes, which appear in the
        dark tile at the top of the review wall, but their ratings carry zero weight on that project.
      </p>
    ),
  },
  {
    id: "submit-project",
    section: "submitting",
    question: "How do I submit a project?",
    answer: (
      <>
        <p>
          Click <strong>Submit</strong> in the header and paste the repository link. The form reads the repository and
          fills in the name, address, summary, project type, game, and fork parent for you. Check every guess before
          you send it; you can change anything.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>You need the Community tier or higher.</li>
          <li>
            The project needs a public repository on github.com, gitlab.com, or codeberg.org. Each repository can only
            be listed once.
          </li>
          <li>
            Games come from Wikidata, with IGDB as a backup. If you can&apos;t find a game, try its original title or
            a shorter search. Homebrew and prototypes can be added by a moderator.
          </li>
          <li>
            If the repository belongs to a GitHub or GitLab account you&apos;ve linked here, you become its verified
            Maintainer and can publish releases from the project page. Repositories owned by organizations, and
            Codeberg repositories, can&apos;t be verified yet.
          </li>
        </ul>
        <p>
          <strong>Game version</strong> is optional. Leave it empty unless your project only works with one release of
          the game. When it does, say which: for example <em>Rev A (990608)</em> versus <em>Rev B</em> for Street
          Fighter III: 3rd Strike, or <em>Japan</em> versus <em>USA/Europe</em> ROMs. Players use it to find the right
          copy of the game.
        </p>
      </>
    ),
  },
  {
    id: "security-report",
    section: "submitting",
    question: "How do I report malware?",
    answer: (
      <>
        <p>
          Open the project and expand <strong>Report a security issue</strong> at the bottom of the page. It only
          appears once you&apos;re signed in at the Community tier or higher, so it&apos;s hidden for email-only
          accounts.
        </p>
        <p>
          Reports need sandbox evidence: a link to a VirusTotal, Hybrid Analysis, or Any.Run report. Anyone can claim
          a file has a virus, so a report doesn&apos;t affect the score until a moderator checks the evidence and
          verifies it. Shipping a new release doesn&apos;t clear a verified report; a moderator has to mark it resolved,
          or the new release has to scan clean on VirusTotal.
        </p>
      </>
    ),
  },
  {
    id: "unsigned-heuristic",
    section: "submitting",
    question: "What is an \u201cUnsigned Binary Heuristic\u201d?",
    answer: (
      <p>
        It means one to three antivirus engines on VirusTotal flagged the release. That&apos;s common for unsigned
        homebrew software and usually isn&apos;t malware, so it costs no points. With four or more detections, the
        Security Trust Index starts dropping.
      </p>
    ),
  },
  {
    id: "fork-linking",
    section: "submitting",
    question: "How do I mark a project as a fork of another?",
    answer: (
      <p>
        Developer-tier accounts and above see a <strong>Link Fork Parent</strong> control in the Fork lineage tile on
        a project page. Pick the upstream project and save. Once a parent is set, only the project&apos;s maintainer
        can change it.
      </p>
    ),
  },
  {
    id: "rate-limits",
    section: "submitting",
    question: "Why was my review or report refused?",
    answer: (
      <>
        <p>The message under the form says why. The most common reasons:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>You already reviewed that release.</li>
          <li>The evidence link isn&apos;t from VirusTotal, Hybrid Analysis, or Any.Run.</li>
          <li>
            You hit a rate limit: 10 reviews per hour, 20 fork links per hour, or 5 security reports per day. The
            message says when you can try again.
          </li>
        </ul>
      </>
    ),
  },
] as const satisfies readonly FaqEntry[];

export type FaqId = (typeof FAQ)[number]["id"];
