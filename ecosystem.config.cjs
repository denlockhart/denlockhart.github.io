/** PM2 config — keeps the local site running in the background. */
module.exports = {
  apps: [
    {
      name: "denlockhart-site",
      script: "node_modules/serve/build/main.js",
      args: ". -l 3000",
      autorestart: true,
      watch: false,
      max_restarts: 20,
      restart_delay: 2000,
    },
  ],
};
