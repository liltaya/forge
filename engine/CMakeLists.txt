add_library(
    forge_engine STATIC
    src/alarms.cpp
    src/parameters.cpp
    src/plant.cpp
    src/sensors.cpp
    src/simulation.cpp
)

target_include_directories(forge_engine PUBLIC include)

# Contracted multiply-adds would make results depend on the compiler's choices.
target_compile_options(
    forge_engine
    PUBLIC
        -ffp-contract=off
    PRIVATE
        -Wall -Wextra -Wpedantic -Wshadow -Wconversion
)

if(ENABLE_SANITIZERS)
    target_compile_options(
        forge_engine PUBLIC -fsanitize=address,undefined -fno-omit-frame-pointer -g
    )
    target_link_options(forge_engine PUBLIC -fsanitize=address,undefined)
endif()

if(NOT BUILD_TESTING)
    return()
endif()

include(FetchContent)

FetchContent_Declare(
    googletest
    URL
        https://github.com/google/googletest/archive/refs/tags/v1.18.0.zip
    URL_HASH
        SHA256=63b9c77751a5b8f492486005f67533fdc58682b67476fcb91650be5958d5195a
    DOWNLOAD_EXTRACT_TIMESTAMP TRUE
)

set(INSTALL_GTEST OFF CACHE BOOL "" FORCE)
FetchContent_MakeAvailable(googletest)

include(GoogleTest)

add_executable(
    forge_engine_tests
    tests/integrator_test.cpp
    tests/models_test.cpp
    tests/units_test.cpp
    tests/plant_test.cpp
    tests/faults_test.cpp
    tests/interlocks_test.cpp
    tests/sensors_test.cpp
    tests/simulation_test.cpp
)
target_link_libraries(forge_engine_tests PRIVATE forge_engine GTest::gtest_main)
gtest_discover_tests(forge_engine_tests)

add_executable(forge_bench tests/bench.cpp)
target_link_libraries(forge_bench PRIVATE forge_engine)
