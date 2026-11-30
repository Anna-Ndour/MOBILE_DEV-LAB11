# DAUST Messenger – QA Checklist

## 1. Realtime Messaging
- [ ] Open the app on two physical devices.
- [ ] Log in with two different accounts.
- [ ] Send a message from Device A to Device B.
- [ ] Verify that the message appears without refreshing.
- [ ] Reply from Device B and verify on Device A.

## 2. Typing Indicator
- [ ] Open the same conversation on both devices.
- [ ] Start typing on Device A.
- [ ] Verify that Device B displays the typing indicator.
- [ ] Stop typing and verify that the indicator disappears.

## 3. Push Notifications
- [ ] Allow notification permissions.
- [ ] Send a message while the recipient's app is in the background.
- [ ] Verify that a notification appears.
- [ ] Repeat while the app is closed.
- [ ] Tap the notification and verify that the app opens.

## 4. Development Build
- [ ] Verify that the app installs successfully.
- [ ] Verify that the app launches without crashing.
- [ ] Check that camera and photo permissions work.
- [ ] Check that there are no configuration errors.

## Test Results

Date: __________

Device A: __________

Device B: __________

Issues found: __________

Overall status: PASS / FAIL