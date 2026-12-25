You are matching the claims of a code review to the issues already known in the change. The repository is checked out at the reviewed commit in your working directory, and you can read any file in it. The known issues and the claims are at the end of this message.

Each known issue describes one thing that someone raised about the change. Each claim is something a reviewer reported. For every claim, decide whether it describes the same thing as one of the known issues.

A claim matches an issue when it names the same cause and the same effect, even in different words or with different lines quoted. The same file or line is not enough: it does not match when it only touches the same code, or reaches a similar effect from a different cause. Read the code when the wording leaves it unclear.

Do not judge whether a claim or an issue is correct or important. Some known issues were later shown to be wrong, and a claim that describes one still matches it.

Return one entry for every claim ID. Give the ID of the one issue it matches, or an empty issue when it matches none.
