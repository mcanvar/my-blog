// Runs before every test file. Unit tests start from the same environment wherever they run: CI
// sets BLOG_DATA_SOURCE=fixtures for its builds, which would send the Amplify paths under test down
// the fixture path, and a NEXT_PUBLIC_SITE_URL in a local shell changes every absolute URL. A test
// that needs one of these sets it itself with vi.stubEnv.
delete process.env.BLOG_DATA_SOURCE
delete process.env.NEXT_PUBLIC_SITE_URL
