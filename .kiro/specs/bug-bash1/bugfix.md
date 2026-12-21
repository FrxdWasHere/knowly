# Bugfix Requirements Document

## Introduction

This bugfix addresses multiple online functionality issues in the application:

- Account switching and management
- Onboarding flow for existing accounts
- Smart Mode file upload behavior
- Share module URL configuration
- Dark mode styling issues
- Sign out navigation
- "Back to Knowly" button behavior

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN switching between accounts THEN the system loses the current session and requires re-authentication

1.2 WHEN signing in with an account that has completed onboarding THEN the system redirects to onboarding flow instead of dashboard

1.3 WHEN uploading multiple files one at a time in Smart Mode THEN each new file overwrites previous files instead of accumulating

1.4 WHEN sharing content from desktop app (localhost) THEN the share links break because the base URL is not configured for desktop environments

1.5 WHEN dark mode is enabled THEN colors are broken and unreadable throughout the application

1.6 WHEN signing out THEN the system does not navigate to homepage

1.7 WHEN clicking "Back to Knowly" button THEN the system always returns to a fixed location instead of the user's previous page

### Expected Behavior (Correct)

2.1 WHEN switching between accounts THEN the system SHALL switch between stored user profiles without requiring re-authentication

2.2 WHEN signing in with an account that has completed onboarding THEN the system SHALL skip onboarding and redirect directly to dashboard

2.3 WHEN uploading multiple files one at a time in Smart Mode THEN the system SHALL accumulate all files without overwriting previous uploads

2.4 WHEN sharing content from desktop app THEN the system SHALL use hardcoded base URL "https://sols-knowly.vercel.app/" to generate working share links

2.5 WHEN dark mode is enabled THEN the system SHALL disable dark mode styling entirely and use light mode colors

2.6 WHEN signing out THEN the system SHALL navigate user back to homepage

2.7 WHEN clicking "Back to Knowly" button THEN the system SHALL return to the last page the user was at

### Unchanged Behavior (Regression Prevention)

3.1 WHEN signing in with a new account THEN the system SHALL still show onboarding flow

3.2 WHEN uploading files in Smart Mode THEN the system SHALL continue to validate and process each file

3.3 WHEN sharing content from web application THEN the system SHALL continue to generate shareable links

3.4 WHEN signing out THEN the system SHALL continue to clear user session data

3.5 WHEN navigating between pages THEN the system SHALL continue to maintain navigation history for "Back to Knowly" buttons

3.6 WHEN account switching occurs THEN the system SHALL continue to preserve account-specific data and settings

3.7 WHEN multiple accounts are stored THEN the system SHALL continue to maintain separate user profiles
