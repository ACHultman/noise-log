# Recording audio: what the law says, and what is not settled

Read on 2026-12-24. This is information, not legal advice. I am a programmer, not a lawyer, and this covers British Columbia only.

The app's default is to keep no audio at all. It measures the level and throws the sound away. A clip is something you ask for, one per entry, 30 seconds at most, kept on the device, deletable, and listed in the report by file name and checksum instead of embedded. The reasons are below.

Every quotation is also in `src/core/rules/recording.ts`, with its link. On the day I read them I checked each one against a saved copy of the source.

## Criminal Code

Source: Criminal Code, R.S.C. 1985, c. C-46, ss. 183, 183.1, 184. The Justice Laws site refused automated access, so I read the Department of Justice's own XML of the Act from its public repository; that file dates itself current to 2026-07-21, last amended 2026-07-18. I did not see the "current to" banner on the website.

- s. 184(1) makes it an offence to knowingly intercept a private communication by means of an electro-magnetic, acoustic, mechanical or other device.
- s. 183 defines a private communication as an oral communication made under circumstances in which it is reasonable for the originator to expect that it will not be intercepted by any person other than the person intended to receive it.
- s. 184(2)(a) exempts a person who has the consent of the originator or of the person intended to receive it. Canada is a "one party consent" country, but the one party has to be a party. You are not a party to your neighbours' conversation. Goldman v. R., [1980] 1 S.C.R. 976 and R. v. Duarte, [1990] 1 S.C.R. 30 are the Supreme Court cases on what consent and interception mean.

A jackhammer is not a communication. A subwoofer is not a communication. Voices are the risk: a clip made to capture music may also capture people talking.

## BC Privacy Act

Source: Privacy Act, R.S.B.C. 1996, c. 373, current to December 15, 2026, https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/96373_01.

- s. 1(1) makes it a tort, actionable without proof of damage, to violate another person's privacy wilfully and without a claim of right.
- s. 1(4) says privacy may be violated by eavesdropping or surveillance, whether or not accomplished by trespass.
- s. 1(2) and (3) make it a question of what is reasonable in the circumstances, with regard to the relationship between the parties.

The one neighbour case I read is Wasserman v. Hall, 2009 BCSC 1318 (https://www.bccourts.ca/jdb-txt/SC/09/13/2009BCSC1318.htm): a video camera pointed at a neighbour's property for months was a violation. That is a long way from a 30-second clip of bass, but it is the nearest thing I found.

## Privacy statutes for organisations

The Personal Information Protection Act, S.B.C. 2003, c. 63, s. 3(2)(a) does not apply to personal information collected, used or disclosed for personal or domestic purposes. The federal PIPEDA has the same carve-out at s. 4(2)(b). Neither the federal nor the BC privacy commissioner has published guidance on recording a neighbour's noise that I could find.

## What tribunals do with logs, apps and recordings

**Civil Resolution Tribunal (strata disputes).** I read nine decisions. The pattern:

- A nuisance claim needs objective evidence, and the test is what an ordinary person would find intolerable (Abbrusci v. The Owners, Strata Plan EPS 4099, 2024 BCCRT 1038, paras. 24 to 26).
- The same decision gave no weight to readings from an uncalibrated decibel app, and noted that a recording does not show how loud something was in the room. This is the strongest reason the app refuses to print decibel numbers.
- A consistent, dated log has been accepted as reliable (Tran v. The Owners, Strata Plan VIS 6828, 2021 BCCRT 28, para. 61), and there is no decibel threshold that decides a case (para. 57). The privacy of recordings was raised in that case and not decided (paras. 21, 37).
- A recording with no time or place attached got little weight (Selvendran, 2025 BCCRT 877, para. 18).
- Frequency counts: in Knowlan v. Zenuk, 2023 BCCRT 395, noise on 63 percent of nights supported $4,500.

So what helps is what the app is built around: dates, times, durations, where you were, and how often.

**Residential Tenancy Branch.** Its Rules of Procedure (in effect December 1, 2026), rule 3.10.1, and Policy Guideline 42 on digital evidence say audio must be authenticated, complete, not misleading and intelligible, and that a recording made in violation of privacy law may not be considered. Accepted audio formats include m4a, mp3 and wav. The app prefers MP4/AAC (m4a) for that reason, records the SHA-256 of each clip when it is made, and verifies it on import.

## What is not settled

- Whether a neighbour's speech that carries through a wall is a "private communication". It turns on whether the speaker could reasonably expect not to be recorded, which depends on the building and how loudly they spoke. I found no appeal decision on it.
- How "knowingly" applies when you record a noise and voices happen to be in it.
- Whether a short clip with muffled voices could support a Privacy Act claim.
- Whether giving a clip to a landlord or a strata council is still a "personal or domestic" purpose.
- How Residential Tenancy Branch arbitrators treat short clips of noise. I read the rules and the guideline, not decisions.

## Looked for and not verified

- R. v. Davie, which is often cited for consent. I did not find a copy to read.
- Johnson v. British Columbia (Civil Resolution Tribunal), 2026 BCSC 823. Not read.
- The currency banner on the Justice Laws website.

## What the app will not do

- Record in the background, on a timer, or with the screen off. The microphone is live only while the app is open on the Log or Setup screen, and a banner across the top says so the whole time. Leaving the screen is refused while it is live.
- Record for long. One clip per entry, 30 seconds at most, on an explicit tap.
- Transcribe speech, separate voices or identify anyone.
- Send a clip anywhere.

If voices are audible in a clip, the cautious course is not to keep it. The log entry and the level are the evidence; the clip is an illustration.
