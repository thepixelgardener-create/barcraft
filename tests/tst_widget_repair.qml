import QtQuick
import QtTest
import ".."
import "../WidgetRepair.js" as Limit

// The bar's side of WidgetRepair is a list of hosts with a `componentMissing`
// flag; Omarchy's side is a rescan that may or may not bring components back.
Item {
  id: harness

  property int rescans: 0
  // What a rescan does, set by each test.
  property var onRescan: null

  component Host: QtObject {
    property string moduleName: ""
    property bool componentMissing: false
  }

  Component {
    id: repairComponent
    WidgetRepair {
      settleMs: 20
      recheckMs: 40
      rescanFn: function() {
        harness.rescans++
        if (harness.onRescan) harness.onRescan()
      }
    }
  }

  Component {
    id: hostComponent
    Host { }
  }

  TestCase {
    name: "WidgetRepair"
    when: windowShown

    function init() {
      harness.rescans = 0
      harness.onRescan = null
      Limit._futile = 0
      Limit._latest = 0
    }

    function hosts(names) {
      return names.map(name => createTemporaryObject(hostComponent, harness, { moduleName: name, componentMissing: true }))
    }

    function repairFor(list) {
      const repair = createTemporaryObject(repairComponent, harness, { hosts: list })
      verify(repair)
      return repair
    }

    // Longer than every settle and recheck these tests can still have ahead.
    function settle() { wait(250) }

    function revive(list) { list.forEach(host => host.componentMissing = false) }

    function test_an_emptied_bar_is_filled_by_one_rescan() {
      const list = hosts(["omarchy.clock", "omarchy.audio", "omarchy.power"])
      harness.onRescan = () => revive(list)
      repairFor(list).schedule()
      compare(harness.rescans, 0)
      tryCompare(harness, "rescans", 1)
      settle()
      compare(harness.rescans, 1)
    }

    function test_a_widget_that_is_only_compiling_needs_none() {
      const list = hosts(["acme.new"])
      repairFor(list).schedule()
      revive(list)
      settle()
      compare(harness.rescans, 0)
    }

    function test_widgets_still_arriving_push_the_check_back() {
      const list = hosts(["omarchy.clock", "omarchy.audio"])
      const repair = repairFor(list)
      repair.settleMs = 300
      repair.schedule()
      wait(200)
      revive([list[0]])
      repair.schedule()
      wait(200)
      compare(harness.rescans, 0)
      revive([list[1]])
      repair.schedule()
      wait(400)
      compare(harness.rescans, 0)
    }

    function test_an_arrival_does_not_cut_a_rescans_time_short() {
      const list = hosts(["omarchy.clock", "acme.slow"])
      const repair = repairFor(list)
      repair.recheckMs = 400
      repair.schedule()
      tryCompare(harness, "rescans", 1)
      revive([list[0]])
      repair.schedule()
      wait(200)
      compare(harness.rescans, 1)
      revive([list[1]])
      wait(400)
      compare(harness.rescans, 1)
    }

    function test_a_widget_that_never_loads_is_left_alone_after_two_rescans() {
      const list = hosts(["acme.broken"])
      const repair = repairFor(list)
      repair.schedule()
      tryCompare(harness, "rescans", 2)
      settle()
      compare(harness.rescans, 2)
      repair.schedule()
      settle()
      compare(harness.rescans, 2)
    }

    function test_a_broken_widget_does_not_stop_the_others_from_coming_back() {
      const list = hosts(["acme.broken", "omarchy.clock"])
      const clock = list[1]
      clock.componentMissing = false
      const repair = repairFor(list)
      repair.schedule()
      tryCompare(harness, "rescans", 2)
      settle()
      harness.onRescan = () => clock.componentMissing = false
      clock.componentMissing = true
      repair.schedule()
      tryCompare(clock, "componentMissing", false)
      settle()
      compare(harness.rescans, 3)
    }

    function test_a_widget_that_came_back_can_be_brought_back_again() {
      const list = hosts(["omarchy.clock"])
      harness.onRescan = () => revive(list)
      const repair = repairFor(list)
      for (let i = 1; i <= 4; i++) {
        list[0].componentMissing = true
        repair.schedule()
        tryCompare(harness, "rescans", i)
        settle()
        compare(harness.rescans, i)
      }
    }

    function test_a_rescan_that_rebuilds_the_bar_cannot_loop() {
      // Every rescan ends this bar and starts one whose widgets are missing.
      let bar = null
      const build = () => {
        bar = repairComponent.createObject(harness, { hosts: hosts(["omarchy.clock"]) })
        bar.schedule()
      }
      harness.onRescan = () => { bar.destroy(); Qt.callLater(build) }
      build()
      tryCompare(harness, "rescans", Limit.QUICK_RESCANS)
      settle()
      compare(harness.rescans, Limit.QUICK_RESCANS)
      bar.destroy()
    }

    function test_repairs_that_work_are_never_held_back() {
      // A widget that never loads sits next to one that is lost every time
      // the bar is rebuilt.
      for (let i = 1; i <= 2 * Limit.QUICK_RESCANS; i++) {
        const list = hosts(["omarchy.clock", "acme.broken"])
        harness.onRescan = () => list[0].componentMissing = false
        const bar = repairComponent.createObject(harness, { hosts: list })
        bar.schedule()
        tryCompare(harness, "rescans", 2 * i)
        settle()
        compare(harness.rescans, 2 * i)
        compare(list[0].componentMissing, false)
        bar.destroy()
      }
    }

    function test_a_postponed_repair_still_happens() {
      Limit._futile = Limit.QUICK_RESCANS
      Limit._latest = Date.now() - Limit.REST_MS + 150
      const list = hosts(["omarchy.clock"])
      harness.onRescan = () => revive(list)
      repairFor(list).schedule()
      wait(80)
      compare(harness.rescans, 0)
      tryCompare(harness, "rescans", 1)
      compare(list[0].componentMissing, false)
      settle()
      compare(Limit._futile, 0)
    }

    function test_futile_rescans_become_rare() {
      for (let i = 0; i < Limit.QUICK_RESCANS; i++) {
        compare(Limit.waitFor(1000 + i), 0)
        Limit.asked(1000 + i)
      }
      const latest = 1000 + Limit.QUICK_RESCANS - 1
      compare(Limit.waitFor(latest), Limit.REST_MS)
      compare(Limit.waitFor(latest + Limit.REST_MS - 1), 1)
      compare(Limit.waitFor(latest + Limit.REST_MS), 0)
      Limit.asked(latest + Limit.REST_MS)
      compare(Limit.waitFor(latest + Limit.REST_MS), Limit.REST_MS)
      Limit.worked()
      compare(Limit.waitFor(latest + Limit.REST_MS), 0)
    }

    function test_setting_the_clock_back_does_not_block_repairs() {
      for (let i = 0; i < Limit.QUICK_RESCANS; i++) Limit.asked(5000000)
      compare(Limit.waitFor(1000000), 0)
    }

    function test_a_removed_host_is_ignored() {
      const repair = repairFor([null].concat(hosts(["omarchy.clock"])))
      harness.onRescan = () => revive(repair.hosts.slice(1))
      repair.schedule()
      tryCompare(harness, "rescans", 1)
      settle()
      compare(harness.rescans, 1)
    }
  }
}
