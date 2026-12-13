# Jovie iOS App Store submission hold

App Store submissions are held until Tim releases the hold. Every path that
submits for App Review, releases a version, or requests external TestFlight
beta review must call `.github/scripts/app-store-submit-hold.sh` before the
operation. Internal TestFlight uploads can continue.

Treat the GitHub Actions repository variable `APP_STORE_SUBMIT_HOLD` as held
when it is unset or set to any value other than `released`. Only Tim sets
`released`, after explicitly lifting the hold. App Store Connect submissions
through the web UI remain an explicit operator action.

In a workflow, map `APP_STORE_SUBMIT_HOLD` from
`${{ vars.APP_STORE_SUBMIT_HOLD }}` on the submitting step. Use Bash and start
its `run` block with `bash .github/scripts/app-store-submit-hold.sh || exit 1`.
In the Fastfile, put `sh("bash .github/scripts/app-store-submit-hold.sh")`
immediately before each submitting action in the same block, and pass the
repository variable from any workflow invoking the lane.
