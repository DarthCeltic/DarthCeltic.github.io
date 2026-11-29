# Check the visitor fraction path

Run the test from the Pages repository root with Python and Playwright
installed. Use the installed Chrome browser or install Playwright Chromium
and omit the channel flag.

~~~text
python -B tests/visitor_fraction_browser.py --channel chrome --out PATH_TO_NEW_OUTPUT_DIRECTORY
~~~

The test starts a loopback server and opens fresh desktop and phone-sized
browser sessions. It works through the homepage triangle and fraction
actions, saves and downloads the fraction receipt, rejects a changed
witness, and checks that editing the input invalidates the previous result.

The downloaded witness is independently checkable with Python alone:

~~~text
python -B tests/verify_fraction_receipt.py PATH_TO_DOWNLOADED_RECEIPT.json
~~~

This verifier checks a successful witness and the recorded bounds and
counts for that witness. Results for stopped searches and searches that
found no witness have a different scope.
