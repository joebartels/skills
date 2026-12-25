You are grading a code review against an answer key. The repository is checked out at the reviewed commit in your working directory, and you can read any file in it. The labels and the claims are at the end of this message.

Each label describes one thing about the code: its cause, where it is and what it leads to. Each claim is something a reviewer reported. For every claim, decide whether it describes the same thing as one of the labels.

A claim matches a label when it names the same cause and the same effect, even in different words or with different lines quoted. It does not match when it only touches the same code, or reaches a similar effect from a different cause. Read the code when the wording leaves it unclear.

Do not judge whether a claim is correct or important. A label may describe something that is not a defect, and a claim that describes it still matches.

Return one entry for every claim ID. Give the ID of the one label it matches, or an empty label when it matches none.
