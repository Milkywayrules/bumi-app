// Shows the reminders that arrive while the app is closed. It keeps no pages, so nothing here can get old.
// The browser runs this file as it is, without the build.

self.addEventListener("push", (event) => {
  // The words come from our server, and only this browser can read them. apps/server/src/push/service.ts
  const { title, body, navigate, tag } = event.data.json().notification;
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/app-192.png",
      badge: "/icons/badge-96.png",
      data: navigate,
      tag, // a repeat takes the place of the first one
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const address = event.notification.data;
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((pages) => pages.find(({ url }) => url === address)?.focus() ?? self.clients.openWindow(address)),
  );
});
