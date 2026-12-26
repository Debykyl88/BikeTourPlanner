import puppeteer from 'puppeteer-core'

// GitHub runners have no GPU, and Chrome no longer falls back to software WebGL by itself
export const launch = (viewport = { width: 1440, height: 900 }) =>
    puppeteer.launch({
        executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
        args: ['--hide-scrollbars', ...(process.env.CI ? ['--no-sandbox', '--disable-setuid-sandbox', '--enable-unsafe-swiftshader'] : [])],
        defaultViewport: viewport,
    })
