# Prior art

Looked at on 2026-12-24.

| What                                                                    | What it does                                                                                                                  | How noise-log differs                                                                                                           |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| The Noise App (RHE Global, UK), https://thenoiseapp.com/overview        | Records 30-second clips and uploads them, with an account and location data, to a council or housing provider that subscribes | Nothing is uploaded. There is no account and no subscriber. Audio is optional and stays on the phone. Canadian rules            |
| NIOSH Sound Level Meter, https://www.cdc.gov/niosh/noise/about/app.html | A validated occupational meter for iOS                                                                                        | Not a meter. A log, with relative levels, in a browser, on any phone                                                            |
| Decibel X, Sound Meter and similar                                      | Show a dB number                                                                                                              | noise-log will not show a dB number without a calibration, and says why                                                         |
| SoundPrint                                                              | Crowd-sourced loudness of restaurants and venues                                                                              | Different problem: a venue you choose, not a home you cannot leave                                                              |
| fredle/noise-diary (iOS, UK)                                            | Native diary with a relative level                                                                                            | Web, installable, no App Store. Report, rules data, weighted levels and bands                                                   |
| federicocroletti-tech/noise-diary (Italian PWA)                         | Diary with a subjective 1 to 5 rating                                                                                         | Adds measurement, the report and rules. Keeps the 1 to 5 rating as an optional field                                            |
| Paper noise diaries from councils                                       | A sheet with date, start, end, description, how it affected you, and a signature                                              | The same fields, filled by two taps at 6 a.m., plus a measured level and a printable report that ends with the same declaration |

The paper diaries are the real ancestor. I read the sheets from St Albans, Rushmoor and Oadby and Wigston in England, and from Penticton (https://www.penticton.ca/sites/default/files/docs/city-hall/Noise-Log-June2019.pdf) and Langford (https://langford.ca/wp-content/uploads/2020/10/noise-evidence-log.pdf) in British Columbia. They agree on what to record: date, start and end time, what it was, where it came from, how it affected you, and a signed statement that it is true. The entry form and the report follow them.

I did not find a Canadian app that does this.

## The name

`noise-log` was free on npm and under github.com/ACHultman when I checked. It says what the thing is.
