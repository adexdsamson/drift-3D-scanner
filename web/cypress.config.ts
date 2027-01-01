import { defineConfig } from 'cypress'

export default defineConfig({
  e2e: {
    // The address that the API accepts on a developer's machine. CI serves the built files here too.
    baseUrl: 'http://localhost:5173',
    specPattern: 'cypress/e2e/**/*.cy.ts',
    supportFile: false,
    setupNodeEvents(on) {
      on('before:browser:launch', (browser, options) => {
        // CI has no graphics card, and Chrome does not draw WebGL without one unless it is told to.
        if (browser.family === 'chromium' && browser.name !== 'electron') {
          options.args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader')
        }
        return options
      })
    },
  },
  // Wider than a phone, where people can only look.
  viewportWidth: 1280,
  viewportHeight: 800,
  defaultCommandTimeout: 15_000,
})
