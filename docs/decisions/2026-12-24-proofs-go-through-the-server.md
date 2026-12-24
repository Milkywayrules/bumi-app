# A proof goes through our server, never straight to the storage

- Status: accepted
- Decided by: captain

The browser sends a photo or PDF to our server, which checks it, removes the notes in it and stores it. Opening one goes the same way back. This replaces the plan of signed links to the storage.

## Why

- The server has to read every file anyway, to check it and to remove the place where it was taken. With signed links the whole photo would first lie in the storage with its place, and someone would have to clear it away.
- A signed link opens for everybody who has it. Now a proof opens only for somebody who is signed in and lives there, also a minute after they left.
- The storage needs no rule for browsers, and its address is nowhere in the page. That is one step less in the setup and one host less in the rules of the page.
- The cost is small: a photo has a few megabytes, and a family adds some each month.

We remove the notes with our own code, about 250 lines without a library. It copies the pieces of the file that make the picture and leaves out the rest.

## What we rejected

- **Signed links**, for the reasons above.
- **An image library such as sharp.** It would decode hostile files on the server, with much more code and much more memory. We only take something out, so nothing has to be decoded. The browser can make photos smaller before it sends them.

## What would make us reopen this

Uploads slow the server down, or we want to show small versions of many photos at once.
