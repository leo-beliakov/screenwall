-- The Screenwall app for the Mac. Opening it starts Screenwall, unless one is already running, and shows the start
-- screen in the browser; quitting it stops the Screenwall it started. The work is done by run-screenwall.sh, which
-- make-app.sh puts inside the app.

on run
	showStartScreen()
end run

-- Clicking the app in the Dock while it runs shows the start screen again.
on reopen
	showStartScreen()
end reopen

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
