import QtQuick

QtObject {
  signal read(string line)
  function receive(output) { output.split("\n").filter(line => line).forEach(line => read(line)) }
}
