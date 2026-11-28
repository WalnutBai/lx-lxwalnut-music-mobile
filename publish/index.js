const chalk = require('chalk')
const updateVersionFile = require('./utils/updateChangeLog')

const run = async () => {
  await updateVersionFile(process.argv.slice(2)[0])
  console.log(chalk.green('日志更新完成~'))

}

run()
