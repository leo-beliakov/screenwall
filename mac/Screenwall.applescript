-- The Screenwall app for the Mac. Opening it starts Screenwall, unless one is already running, and shows the start
-- screen in the browser; quitting it stops the Screenwall it started. That Screenwall stops by itself once no tab has
-- it open, and the app quits with it, so the Dock shows the app only while its Screenwall runs. The work is done by
-- run-screenwall.sh, which make-app.sh puts inside the app.

on run
	showStartScreen()
end run

-- Clicking the app in the Dock while it runs shows the start screen again.
on reopen
	showStartScreen()
end reopen

-- Every few seconds the app checks that its Screenwall still runs. With one it didn't start, say one started from a
-- terminal, it has nothing to watch, so it quits right after showing the start screen.
on idle
	try
		runHelper("is-running")
	on error
		quit
	end try
	return 5
end idle

on quit
	try
		runHelper("stop")
	end try
	continue quit
end quit

on showStartScreen()
	try
		runHelper("show")
	on error errorText
		display alert "Screenwall couldn’t start" message errorText as critical
		quit
	end try
end showStartScreen

on runHelper(command)
	set helperPath to POSIX path of (path to resource "run-screenwall.sh")
	do shell script quoted form of helperPath & " " & command
end runHelper
