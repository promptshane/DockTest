import { isLowSignalForward } from "../gmail.js";

const badSample = `
---------- Forwarded message ---------
From: Ron Shane <ron@example.com>
Date: Fri, Oct 3, 2025 at 2:10 PM
Subject: CC
To: Casey Shane <casey@example.com>
FYI
`;

const goodSample = `
---------- Forwarded message ---------
From: Ron Shane <ron@example.com>
Date: Fri, Oct 3, 2025 at 2:10 PM
Subject: CC
To: Casey Shane <casey@example.com>

Here is the trade recap and article you asked for.
We added positions in XYZ and reduced ABC. See details below.
`;

function assert(condition, msg) {
  if (!condition) {
    console.error(msg);
    process.exit(1);
  }
}

const badResult = isLowSignalForward("CC", badSample);
console.log("Bad sample result:", badResult);
assert(badResult.skip, "Bad sample should be classified as low-signal/bad");

const goodResult = isLowSignalForward("CC", goodSample);
console.log("Good sample result:", goodResult);
assert(!goodResult.skip, "Good sample should be classified as eligible");

console.log("Classifier test passed.");
